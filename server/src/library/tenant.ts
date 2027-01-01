import fs from 'node:fs'
import path from 'node:path'
import ID3 from 'node-id3'
import { runScanWithState, trackId, type ScanState, type TrackInfo } from './scan'
import { buildMetaCandidates, writeTrackTags } from './metadata'
import { hasCachedCover, dropCoverCache } from './cover-cache'
import { clearTenantLibrary, commitTenantSettings, commitTenantTracks, readTenantLibrary } from '@/db/tenant-library'
import { type MetaOverride, setOverride, getOverride, listOverrides, removeOverride, applyOverrides } from '@/db/track-meta'
import { DEFAULT_DOWNLOAD_SETTINGS, normalizeDownloadSettings, type DownloadSettings } from '@/downloads/template'

// 租户曲库索引与设置以 SQLite 为准，内存只缓存已提交的快照和扫描进度。

export interface TenantSettings {
  /** 该用户扫描目录列表；空数组 = 尚未配置 */
  dirs: string[]
  /** 管理员明确授予该租户的共享目录；普通用户不可自行扩展此列表 */
  adminAuthorizedDirs?: string[]
  /** 扫描完成后自动回填在线封面（默认关闭：自动爬取会给音源带来额外请求） */
  coverAuto?: boolean
  /** 下载落盘设置（第十二轮）：目录/文件名模板、冲突策略、并行数；缺失走默认 */
  download?: DownloadSettings
}

export interface TenantState {
  safeUser: string
  tracks: TrackInfo[]
  tracksById: Map<string, TrackInfo>
  scannedAt: number
  settings: TenantSettings
  scanState: ScanState
  revision: number
  /** 供 grouping.ts 复用（缓存键） */
  maxMtime: number
}

const DATA_KEY = 'gusi-tenant-library-v1'

/** Collision-free storage key; preserve legacy paths for ordinary safe usernames. */
const safeName = (u: string): string => {
  const name = String(u ?? '')
  if (/^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,64}$/.test(name)) return name
  return '~u~' + Buffer.from(name, 'utf8').toString('hex')
}

const tenantDir = (safeUser: string): string => {
  const p = path.join(global.lx.dataPath, 'libraries', safeUser)
  try { fs.mkdirSync(p, { recursive: true, mode: 0o700 }) } catch { /* ignore */ }
  return p
}

// 内存以实际账号为键，目录映射只用于旧数据和封面文件。
const tenants = new Map<string, TenantState>()

/** Resolve fnOS-provided authorized roots at request time so config_callback changes take effect. */
const systemAuthorizedDirs = (): string[] => {
  let raw = ''
  const snapshotFile = process.env.GS_ACCESSIBLE_PATHS_FILE
  if (snapshotFile) {
    try {
      const text = fs.readFileSync(snapshotFile, 'utf8')
      const m = /^TRIM_DATA_ACCESSIBLE_PATHS='([\\s\\S]*?)'$/m.exec(text)
      if (m) raw = m[1]
    } catch {}
  }
  if (!raw) raw = process.env.GS_ACCESSIBLE_PATHS ?? process.env.TRIM_DATA_ACCESSIBLE_PATHS ?? ''
  return raw.split(path.delimiter).map(s => s.trim()).filter(Boolean)
}

const canonicalExistingPath = (input: string): string | null => {
  try { return fs.realpathSync.native(input) } catch { return null }
}

const within = (child: string, root: string): boolean => {
  const rel = path.relative(root, child)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

const authorizedRoots = (rawUser: string, adminDirs: string[] = []): string[] => [
  path.join(global.lx.dataPath, 'library', rawUser),
  ...adminDirs,
].map(root => canonicalExistingPath(path.resolve(root))).filter((root): root is string => !!root)

const systemAuthorizedRoots = (): string[] => systemAuthorizedDirs()
  .map(root => canonicalExistingPath(path.resolve(root)))
  .filter((root): root is string => !!root)

/** The ownership boundary is enforced server-side, not by the directory picker. */
export const isTenantPathAuthorized = (rawUser: string, filePath: string): boolean => {
  const candidate = canonicalExistingPath(path.resolve(filePath))
  if (!candidate) return false
  return rootsFor(rawUser, settingsFor(rawUser)).some(root => within(candidate, root))
}

export const validateTenantDirs = (rawUser: string, dirs: string[], adminDirs?: string[]): string[] => {
  if (!dirs.length) return []
  const roots = [...authorizedRoots(rawUser, adminDirs ?? settingsFor(rawUser).adminAuthorizedDirs), ...systemAuthorizedRoots()]
  if (!roots.length) throw new Error('没有可用的用户专属目录或 fnOS 授权目录')
  const normalized = dirs.map(d => path.resolve(String(d).trim()))
  for (const dir of normalized) {
    const actual = canonicalExistingPath(dir)
    if (!actual || !roots.some(root => within(actual, root))) {
      throw new Error('目录未获授权：只能使用用户专属目录或 fnOS 系统授权目录')
    }
    if (!fs.statSync(actual).isDirectory()) throw new Error('扫描路径不是目录')
  }
  return normalized
}

const emptyScanState = (): ScanState => ({ scanning: false, total: 0, done: 0, startedAt: 0, finishedAt: 0, error: null })

type ScanDoneHook = (rawUser: string) => void
const scanDoneHooks: ScanDoneHook[] = []

/** 注册「扫描完成」回调（封面回填等模块使用，避免与 tenant 形成循环依赖） */
export const onTenantScanDone = (fn: ScanDoneHook): void => { scanDoneHooks.push(fn) }

/** 用户名的安全目录名（供 cover 缓存等模块定位同一租户目录） */
export const safeUserName = (u: string): string => safeName(u)

/** Legacy sanitizer retained only for detecting ambiguous pre-fix directories; never used for new storage. */
export const legacySafeUserName = (u: string): string => {
  const s = (u || '').replace(/[^A-Za-z0-9_.-]/g, '_').substring(0, 64)
  return s || 'default'
}

/** 把在线回填封面合并到曲目（仅内存标记） */
const applyCoverFlags = (t: TenantState): void => {
  for (const tr of t.tracks) {
    if (tr.hasCover) {
      if (tr.coverCache) tr.coverCache = undefined
      continue
    }
    tr.coverCache = hasCachedCover(t.safeUser, tr.id) ? true : undefined
  }
}

/** 重新合并回填封面标记（回填完成 / 清空缓存后调用） */
export const refreshCoverFlags = (rawUser: string): void => { applyCoverFlags(loadTenant(rawUser)) }

const rootsFor = (rawUser: string, settings: TenantSettings): string[] =>
  [...authorizedRoots(rawUser, settings.adminAuthorizedDirs), ...systemAuthorizedRoots()]

// 配额与授权也会在下载写事务中调用。未缓存的租户不在此处发布内存状态。
const settingsFor = (rawUser: string): TenantSettings =>
  tenants.get(rawUser)?.settings ?? readTenantLibrary(rawUser, safeName(rawUser)).settings

const trackMaxMtime = (tracks: TrackInfo[]): number => tracks.reduce((max, tr) => tr.mtime > max ? tr.mtime : max, 0)

const loadTenant = (rawUser: string): TenantState => {
  const cached = tenants.get(rawUser)
  if (cached) return cached
  const safeUser = safeName(rawUser)
  const snapshot = readTenantLibrary(rawUser, safeUser)
  tenantDir(safeUser)
  // B1：人工锁定的元数据以 SQLite 为权威，载入时覆盖解析值（重扫不覆盖）。
  const tracks = applyOverrides(snapshot.tracks, listOverrides(rawUser))
  const t: TenantState = {
    ...snapshot,
    safeUser,
    tracks,
    tracksById: new Map(tracks.map(x => [x.id, x])),
    scanState: emptyScanState(),
    maxMtime: trackMaxMtime(tracks),
  }
  applyCoverFlags(t)
  tenants.set(rawUser, t)
  return t
}

const evictTenant = (rawUser: string): void => {
  tenants.delete(rawUser)
  dropCoverCache(safeName(rawUser))
}

/** 释放内存中的租户；磁盘快照保留。 */
export const dropTenant = (rawUser: string): void => {
  if (tenants.get(rawUser)?.scanState.scanning) return
  evictTenant(rawUser)
}

/** 仅供现有显式删号清理使用。递增版本令在途扫描无法重新发布。 */
export const purgeTenantLibrary = (rawUser: string): void => {
  clearTenantLibrary(rawUser)
  evictTenant(rawUser)
}

export const listTenants = (): string[] => [...tenants.values()].map(t => t.safeUser)

export const getTenant = (rawUser: string): TenantState => loadTenant(rawUser)

const availableDirs = (rawUser: string, settings: TenantSettings): string[] => settings.dirs.filter(dir => {
  try { return validateTenantDirs(rawUser, [dir], settings.adminAuthorizedDirs ?? []).length === 1 } catch { return false }
})

const publicSettings = (rawUser: string, settings: TenantSettings): TenantSettings => ({
  ...settings,
  dirs: availableDirs(rawUser, settings),
  ...(settings.adminAuthorizedDirs && { adminAuthorizedDirs: [...settings.adminAuthorizedDirs] }),
})

/** 仅返回当前可用目录，暂时离线的已配置目录仍留在持久化设置中。 */
export const getTenantSettings = (rawUser: string): TenantSettings => publicSettings(rawUser, loadTenant(rawUser).settings)

/** 下载设置（归一化后）；旧设置无此字段时返回默认（歌手/专辑/曲名、跳过、并行 3） */
export const getDownloadSettings = (rawUser: string): DownloadSettings => {
  try { return normalizeDownloadSettings(loadTenant(rawUser).settings.download ?? DEFAULT_DOWNLOAD_SETTINGS) }
  catch { return { ...DEFAULT_DOWNLOAD_SETTINGS } }
}

export const getTenantQuotaPaths = (rawUser: string): string[] => {
  const snapshot = tenants.get(rawUser) ?? readTenantLibrary(rawUser, safeName(rawUser))
  const roots = rootsFor(rawUser, snapshot.settings)
  return snapshot.tracks.flatMap(track => {
    const real = canonicalExistingPath(track.filePath)
    return real && roots.some(root => within(real, root)) ? [real] : []
  })
}

/** 保存设置（原子写；保存后立即生效，不自动扫描） */
export const saveTenantSettings = (rawUser: string, patch: Partial<TenantSettings>): TenantSettings => {
  const t = loadTenant(rawUser)
  if (patch.adminAuthorizedDirs !== undefined) throw new Error('共享目录授权仅允许管理员配置')
  const next = { ...t.settings }
  if (patch.coverAuto !== undefined) next.coverAuto = !!patch.coverAuto
  if (patch.download !== undefined) next.download = normalizeDownloadSettings(patch.download)
  if (patch.dirs !== undefined) {
    const requested = (Array.isArray(patch.dirs) ? patch.dirs : [])
      .map(d => String(d).trim()).filter(Boolean).slice(0, 32)
    next.dirs = validateTenantDirs(rawUser, requested)
  }
  return saveSettings(rawUser, t, next)
}

/** Admin-only grant: explicitly records shared roots before assigning them as tenant scan dirs. */
export const saveAdminTenantDirs = (rawUser: string, dirs: string[]): TenantSettings => {
  const t = loadTenant(rawUser)
  const requested = dirs.map(d => String(d).trim()).filter(Boolean).slice(0, 32)
  // Admin assignment itself grants only the selected external roots; replacing the list revokes old grants.
  const grants = [...new Set(requested.filter(dir => {
    try {
      const actual = canonicalExistingPath(path.resolve(dir))
      return !!actual && !authorizedRoots(rawUser).some(root => within(actual, root))
    } catch { return false }
  }))]
  const normalized = validateTenantDirs(rawUser, requested, grants)
  return saveSettings(rawUser, t, { ...t.settings, adminAuthorizedDirs: grants, dirs: normalized })
}

const saveSettings = (rawUser: string, t: TenantState, next: TenantSettings): TenantSettings => {
  commitTenantSettings(rawUser, t.revision, next)
  t.settings = next
  t.revision++
  return publicSettings(rawUser, next)
}

/** 租户统计：tracks/artists/albums/bytes/scannedAt */
export const tenantLibraryStats = (rawUser: string): { tracks: number, artists: number, albums: number, bytes: number, scannedAt: number } => {
  const t = loadTenant(rawUser)
  const artists = new Set<string>()
  const albums = new Set<string>()
  let bytes = 0
  const tracks = t.tracks.filter(tr => isTenantPathAuthorized(rawUser, tr.filePath))
  for (const tr of tracks) {
    if (tr.singer) artists.add(tr.singer)
    if (tr.album) albums.add(`${tr.singer}||${tr.album}`)
    bytes += tr.size
  }
  return { tracks: tracks.length, artists: artists.size, albums: albums.size, bytes, scannedAt: t.scannedAt }
}

export const getTenantTracks = (rawUser: string): TrackInfo[] => loadTenant(rawUser).tracks.filter(tr => isTenantPathAuthorized(rawUser, tr.filePath))
export const getTenantAuthorizedTracks = (rawUser: string): TrackInfo[] => getTenantTracks(rawUser)
export const getTenantTrack = (rawUser: string, id: string): TrackInfo | undefined => {
  const track = loadTenant(rawUser).tracksById.get(id)
  return track && isTenantPathAuthorized(rawUser, track.filePath) ? track : undefined
}
export const getTenantScannedAt = (rawUser: string): number => loadTenant(rawUser).scannedAt

export interface TenantTrackPage { total: number, page: number, size: number, tracks: Array<Omit<TrackInfo, 'filePath'>> }

const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, '')

const toPublic = (t: TrackInfo): Omit<TrackInfo, 'filePath'> => {
  const { filePath: _filePath, ...rest } = t
  return rest
}

export const listTenantTracks = (rawUser: string, opts: { q?: string, page?: number, size?: number }): TenantTrackPage => {
  const t = loadTenant(rawUser)
  const size = Math.max(1, Math.min(200, opts.size ?? 50))
  const page = Math.max(1, Math.min(1e9, opts.page ?? 1))
  let list = t.tracks.filter(tr => isTenantPathAuthorized(rawUser, tr.filePath))
  const q = (opts.q ?? '').trim()
  if (q) {
    const nq = norm(q)
    list = list.filter(tr => {
      const nameN = norm(tr.name)
      const singerN = norm(tr.singer)
      const albumN = norm(tr.album)
      return nameN.includes(nq) || singerN.includes(nq) || albumN.includes(nq)
    })
  }
  const total = list.length
  const start = (page - 1) * size
  return { total, page, size, tracks: list.slice(start, start + size).map(toPublic) }
}

export const searchTenantTracks = (rawUser: string, q: string, limit = 50): Array<Omit<TrackInfo, 'filePath'>> => {
  const t = loadTenant(rawUser)
  const nq = norm(q ?? '')
  if (!nq) return []
  const out: TrackInfo[] = []
  for (const tr of t.tracks) {
    if (!isTenantPathAuthorized(rawUser, tr.filePath)) continue
    if (norm(tr.name).includes(nq) || norm(tr.singer).includes(nq) || norm(tr.album).includes(nq)) {
      out.push(tr)
      if (out.length >= Math.max(1, Math.min(200, limit))) break
    }
  }
  return out.map(toPublic)
}

// ---------------------------------------------------------------------------
// 曲目删除：软删除（文件移入曲库根下的 .gusi-trash/，可人工恢复）
//   安全阀 1：只接受本用户索引里已存在的 id（前端无法传任意路径）
//   安全阀 2：文件必须落在该用户的某个扫描目录内，否则跳过
//   回收站目录以 . 开头 —— scan.ts 会跳过所有点目录，故不会被重新扫回索引
// ---------------------------------------------------------------------------

/** 回收站目录名（点开头 = 扫描器不进入） */
export const TENANT_TRASH_DIRNAME = '.gusi-trash'

const isInside = (child: string, parent: string): boolean => {
  const rel = path.relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/** 同名冲突时在扩展名前插时间戳，避免覆盖回收站里的旧文件 */
const stampName = (p: string, stamp: number): string => {
  const ext = path.extname(p)
  return ext ? p.slice(0, -ext.length) + '.' + stamp + ext : p + '.' + stamp
}

export interface RemoveTracksResult {
  removed: number
  /** 实际移出索引的 id（含「文件已不存在」这种只清索引的）——调用方据此清理歌单里的死引用 */
  removedIds: string[]
  failed: Array<{ id: string, name?: string, reason: string }>
  total: number
  trashDir: string
}

export const removeTenantTracks = (rawUser: string, ids: string[]): RemoveTracksResult => {
  const t = loadTenant(rawUser)
  const dirs = availableDirs(rawUser, t.settings)
  const removed: TrackInfo[] = []
  const moves: Array<{ from: string, to: string }> = []
  const failed: RemoveTracksResult['failed'] = []
  for (const raw of ids) {
    const id = String(raw)
    const tr = t.tracksById.get(id)
    if (!tr) { failed.push({ id, reason: '曲目不存在' }); continue }
    // 取最深匹配的扫描目录作为该文件的归属根
    const owner = dirs.filter(d => isInside(tr.filePath, d)).sort((a, b) => b.length - a.length)[0]
    if (!owner || !isTenantPathAuthorized(rawUser, tr.filePath)) { failed.push({ id, name: tr.name, reason: '文件不在该用户曲库目录内，已跳过' }); continue }
    if (!fs.existsSync(tr.filePath)) {
      // 文件已被外部删除：仅清理索引，仍算删除成功
      removed.push(tr)
      failed.push({ id, name: tr.name, reason: '文件已不存在（已清理索引）' })
      continue
    }
    try {
      const dest = path.join(owner, TENANT_TRASH_DIRNAME, path.relative(owner, tr.filePath))
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      const actualDest = fs.existsSync(dest) ? stampName(dest, Date.now()) : dest
      fs.renameSync(tr.filePath, actualDest)
      moves.push({ from: tr.filePath, to: actualDest })
      removed.push(tr)
    } catch (e) {
      failed.push({ id, name: tr.name, reason: (e as Error).message })
    }
  }
  if (removed.length) {
    const gone = new Set(removed.map(r => r.id))
    try {
      commitTracks(rawUser, t, t.tracks.filter(x => !gone.has(x.id)))
    } catch (err) {
      rollbackMoves(moves, err)
    }
  }
  return { removed: removed.length, removedIds: removed.map(r => r.id), failed, total: t.tracks.length, trashDir: TENANT_TRASH_DIRNAME }
}
// ---------------------------------------------------------------------------
// 回收站：列表 / 恢复 / 彻底删除
//   软删除只是把文件搬进曲库根下的 .gusi-trash/（点开头，扫描器不进），数据并没丢；
//   但此前没有自助入口，用户只能去 NAS 上手动翻点目录。这里补齐闭环。
//   安全阀与删除一致：所有路径都必须落在某个扫描目录的 .gusi-trash/ 之内，
//   杜绝 ../ 之类的越权读取或删除。
// ---------------------------------------------------------------------------

export interface TrashEntry {
  /** 相对 .gusi-trash 的路径，同时也是它在曲库里的原相对路径 */
  relPath: string
  name: string
  singer: string
  album: string
  size: number
  mtime: number
}

export interface TrashOpResult {
  ok: number
  failed: Array<{ path: string, reason: string }>
}

const trashRoots = (rawUser: string): string[] =>
  availableDirs(rawUser, loadTenant(rawUser).settings).map(d => path.join(d, TENANT_TRASH_DIRNAME))

/** 回收站内相对路径 → 绝对路径；不在任何回收站根内则返回 null */
const resolveInTrash = (rawUser: string, relPath: string): string | null => {
  const rel = String(relPath ?? '')
  if (!rel || rel === '.' || path.isAbsolute(rel) || rel.includes('\0')) return null
  if (rel.split(/[\\/]/).some(seg => seg === '..')) return null
  for (const root of trashRoots(rawUser)) {
    const p = path.resolve(root, rel)
    if (isInside(p, root)) return p
  }
  return null
}

const walkTrash = (root: string, cb: (full: string) => void): void => {
  let entries: any[]
  try { entries = fs.readdirSync(root, { withFileTypes: true }) as any[] } catch { return }
  for (const e of entries) {
    const full = path.join(root, e.name)
    if (e.isDirectory()) walkTrash(full, cb)
    else if (e.isFile()) cb(full)
  }
}

export const listTenantTrash = (rawUser: string): TrashEntry[] => {
  const out: TrashEntry[] = []
  for (const root of trashRoots(rawUser)) {
    walkTrash(root, (full) => {
      let st: fs.Stats
      try { st = fs.statSync(full) } catch { return }
      const relPath = path.relative(root, full)
      const seg = relPath.split(path.sep)
      out.push({
        relPath,
        name: path.basename(relPath, path.extname(relPath)),
        singer: seg.length >= 3 ? seg[seg.length - 3] : '',
        album: seg.length >= 2 ? seg[seg.length - 2] : '',
        size: st.size,
        mtime: Math.round(st.mtimeMs),
      })
    })
  }
  return out.sort((a, b) => b.mtime - a.mtime)
}

/** 搬空的目录顺手清掉，回收站里不留一串空壳 */
const pruneEmptyTrashDirs = (rawUser: string): void => {
  for (const root of trashRoots(rawUser)) {
    const prune = (dir: string): void => {
      let entries: any[]
      try { entries = fs.readdirSync(dir, { withFileTypes: true }) as any[] } catch { return }
      for (const e of entries) if (e.isDirectory()) prune(path.join(dir, e.name))
      try { if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir) } catch { /* 非空：留着 */ }
    }
    prune(root)
  }
}

/** 恢复：按原相对路径搬回曲库；原位置已有同名文件时加时间戳，绝不覆盖 */
export const restoreTenantTrash = (rawUser: string, relPaths: string[]): TrashOpResult => {
  const dirs = availableDirs(rawUser, loadTenant(rawUser).settings)
  const result: TrashOpResult = { ok: 0, failed: [] }
  for (const raw of relPaths) {
    const rel = String(raw ?? '')
    const src = resolveInTrash(rawUser, rel)
    if (!src) { result.failed.push({ path: rel, reason: '非法路径' }); continue }
    if (!fs.existsSync(src)) { result.failed.push({ path: rel, reason: '回收站里没有这个文件' }); continue }
    const owner = dirs
      .filter(d => isInside(src, path.join(d, TENANT_TRASH_DIRNAME)))
      .sort((a, b) => b.length - a.length)[0]
    const dest = owner ? path.resolve(owner, rel) : ''
    if (!owner || !isInside(dest, owner)) { result.failed.push({ path: rel, reason: '目标路径越界' }); continue }
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.renameSync(src, fs.existsSync(dest) ? stampName(dest, Date.now()) : dest)
      result.ok++
    } catch (e) { result.failed.push({ path: rel, reason: (e as Error).message }) }
  }
  pruneEmptyTrashDirs(rawUser)
  // 搬回来的文件要重新进索引才能在曲库看到；扫描是异步的，前端稍后刷新即可
  if (result.ok) startTenantScan(rawUser)
  return result
}

/** 彻底删除（不可恢复）；relPaths 传 ['*'] 表示清空整个回收站 */
export const purgeTenantTrash = (rawUser: string, relPaths: string[]): TrashOpResult => {
  const result: TrashOpResult = { ok: 0, failed: [] }
  const targets: string[] = []
  if (relPaths.some(x => String(x) === '*')) {
    for (const root of trashRoots(rawUser)) walkTrash(root, (full) => targets.push(full))
  } else {
    for (const raw of relPaths) {
      const rel = String(raw ?? '')
      const p = resolveInTrash(rawUser, rel)
      if (!p) { result.failed.push({ path: rel, reason: '非法路径' }); continue }
      if (!fs.existsSync(p)) { result.failed.push({ path: rel, reason: '回收站里没有这个文件' }); continue }
      targets.push(p)
    }
  }
  for (const p of targets) {
    try { fs.unlinkSync(p); result.ok++ } catch (e) { result.failed.push({ path: p, reason: (e as Error).message }) }
  }
  pruneEmptyTrashDirs(rawUser)
  return result
}

// ---------------------------------------------------------------------------
// 重命名 / 编辑标签
//   - 重命名改的是磁盘文件名，并同步写回 title 标签：列表显示名优先取标签，
//     只改文件名的话用户会觉得「改了没生效」。
//   - id 由相对路径决定（scan.trackId），重命名后 id 会变；歌单里的
//     local_<id> 引用须由调用方迁移（web/playlists.migrateTrackRefs），否则失效。
//   - 编辑标签走 node-id3 的 update（合并式），未提交的字段（含内嵌封面）原样保留。
//   - 安全阀与删除一致：只认本人索引中的 id，且文件必须在扫描目录内。
// ---------------------------------------------------------------------------

/** 安全阀：曲目所属的最深扫描目录；不在任何目录内返回 null */
const ownerDirOf = (rawUser: string, t: TenantState, filePath: string): string | null => {
  const owner = availableDirs(rawUser, t.settings).filter(d => isInside(filePath, d)).sort((a, b) => b.length - a.length)[0] ?? null
  if (!owner) return null
  const candidate = canonicalExistingPath(path.resolve(filePath))
  const root = canonicalExistingPath(path.resolve(owner))
  return candidate && root && within(candidate, root) ? owner : null
}

/** 先准备缓存，提交成功后一次性切换进程内快照。 */
const commitTracks = (rawUser: string, t: TenantState, tracks: TrackInfo[], scannedAt = t.scannedAt): void => {
  const next = {
    ...t,
    tracks,
    tracksById: new Map(tracks.map(x => [x.id, x])),
    maxMtime: trackMaxMtime(tracks),
    scannedAt,
    revision: t.revision + 1,
  }
  commitTenantTracks(rawUser, t.revision, tracks, scannedAt)
  Object.assign(t, next)
}

/** SQLite 无法撤销文件系统移动，失败时尝试恢复原路径且不覆盖新文件。 */
const rollbackMoves = (moves: Array<{ from: string, to: string }>, cause: unknown): never => {
  const failed: string[] = []
  for (const { from, to } of [...moves].reverse()) {
    try {
      fs.linkSync(to, from)
      fs.unlinkSync(to)
    } catch { failed.push(to) }
  }
  if (failed.length) throw new Error(`曲库修改未提交，部分移动需要手工恢复：${failed.join('、')}`, { cause })
  throw cause
}

/** 文件名合法化：剔除路径分隔与控制字符，禁止首尾点，缺扩展名时沿用原扩展名 */
const safeBaseName = (input: string, oldFilePath: string): { base: string, stem: string } => {
  const raw = String(input ?? '').trim()
  if (!raw) throw new Error('文件名不能为空')
  // 路径分隔符一律替换，避免用 ../ 跳出所在目录
  let name = raw.replace(/[\\/]/g, '_').replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim()
  name = name.replace(/^\.+/, '').replace(/\.+$/, '').trim()
  if (!name) throw new Error('文件名不能为空')
  if (!path.extname(name)) {
    const oldExt = path.extname(oldFilePath)
    if (oldExt) name += oldExt
  }
  const ext = path.extname(name)
  const stem = ext ? name.slice(0, -ext.length) : name
  if (!stem) throw new Error('文件名不能为空')
  if (Buffer.byteLength(name, 'utf8') > 200) throw new Error('文件名过长（上限 200 字节）')
  return { base: name, stem }
}

export interface RenameTrackResult {
  track: TrackInfo
  oldId: string
  newId: string
  renamed: string
  tagUpdated: boolean
  warning?: string
}

export const renameTenantTrack = (rawUser: string, id: string, newName: string): RenameTrackResult => {
  const t = loadTenant(rawUser)
  const tr = t.tracksById.get(String(id))
  if (!tr) throw new Error('曲目不存在')
  const owner = ownerDirOf(rawUser, t, tr.filePath)
  if (!owner) throw new Error('文件不在该用户曲库目录内')
  if (!fs.existsSync(tr.filePath)) throw new Error('文件已不存在，请重新扫描曲库后再试')
  const { base, stem } = safeBaseName(newName, tr.filePath)
  const dest = path.join(path.dirname(tr.filePath), base)
  if (dest === tr.filePath) throw new Error('文件名没有变化')
  if (fs.existsSync(dest)) throw new Error('同目录下已存在同名文件：' + base)
  const oldId = tr.id
  const newRel = path.relative(owner, dest)
  const newId = trackId(newRel)
  if (newId !== oldId && t.tracksById.has(newId)) throw new Error('目标文件名与曲库中已有曲目冲突，请换一个名字')
  fs.renameSync(tr.filePath, dest)

  // 同步 title 标签（仅 mp3）；写标签失败不回滚重命名，如实告知即可
  let tagUpdated = false
  let warning: string | undefined
  if (dest.toLowerCase().endsWith('.mp3')) {
    try {
      const r = ID3.update({ title: stem }, dest) as true | Error
      if (r === true) tagUpdated = true
      else warning = '文件名已修改，但标签写入失败：' + (r?.message || String(r))
    } catch (e: any) {
      warning = '文件名已修改，但标签写入失败：' + (e?.message || String(e))
    }
  } else {
    const fmt = path.extname(dest).replace(/^\./, '').toUpperCase() || '该'
    warning = '文件名已修改；' + fmt + ' 格式暂不支持写标签，列表显示名可能仍取自原标签'
  }

  try {
    const st = fs.statSync(dest)
    const next: TrackInfo = {
      ...tr,
      id: newId,
      filePath: dest,
      relPath: newRel,
      size: st.size,
      mtime: Math.floor(st.mtimeMs),
      name: stem,
    }
    const tracks = t.tracks.filter(x => x.id !== oldId).concat(next)
    tracks.sort((a, b) => a.singer.localeCompare(b.singer) || a.album.localeCompare(b.album) || (a.trackNum ?? 999) - (b.trackNum ?? 999) || a.name.localeCompare(b.name))
    commitTracks(rawUser, t, tracks)
    return { track: next, oldId, newId, renamed: base, tagUpdated, warning }
  } catch (err) {
    return rollbackMoves([{ from: tr.filePath, to: dest }], err)
  }
}

export interface TrackTagPatch {
  title?: string
  artist?: string
  album?: string
  year?: string
  trackNum?: string
}

export const updateTenantTrackTags = (rawUser: string, id: string, patch: TrackTagPatch): { track: TrackInfo } => {
  const t = loadTenant(rawUser)
  const tr = t.tracksById.get(String(id))
  if (!tr) throw new Error('曲目不存在')
  if (!ownerDirOf(rawUser, t, tr.filePath)) throw new Error('文件不在该用户曲库目录内')
  if (!fs.existsSync(tr.filePath)) throw new Error('文件已不存在，请重新扫描曲库后再试')
  const ext = path.extname(tr.filePath).replace(/^\./, '').toLowerCase()
  if (ext !== 'mp3') throw new Error((ext.toUpperCase() || '该') + ' 格式暂不支持写入标签，请用其他工具编辑')

  // 留空 = 不修改；未提交的字段由 node-id3 合并式更新原样保留（含内嵌封面）
  const tags: Record<string, string> = {}
  const pick = (v?: string): string => String(v ?? '').trim()
  if (pick(patch.title)) tags.title = pick(patch.title)
  if (pick(patch.artist)) tags.artist = pick(patch.artist)
  if (pick(patch.album)) tags.album = pick(patch.album)
  if (pick(patch.year)) tags.year = pick(patch.year)
  if (pick(patch.trackNum)) tags.trackNumber = pick(patch.trackNum)
  if (!Object.keys(tags).length) throw new Error('没有需要保存的修改')

  const r = ID3.update(tags, tr.filePath) as true | Error
  if (r !== true) throw new Error('标签写入失败：' + (r?.message || String(r)))

  const st = fs.statSync(tr.filePath)
  const next: TrackInfo = { ...tr, size: st.size, mtime: Math.floor(st.mtimeMs) }
  if (tags.title) next.name = tags.title
  if (tags.artist) next.singer = tags.artist
  if (tags.album !== undefined) next.album = tags.album
  if (tags.year !== undefined) next.year = tags.year
  if (tags.trackNumber !== undefined) next.trackNum = parseInt(tags.trackNumber, 10) || null
  commitTracks(rawUser, t, t.tracks.map(x => x.id === tr.id ? next : x))
  return { track: next }
}

// ---------------------------------------------------------------------------
// 第三阶段 B1：人工锁定元数据（SQLite 权威 + 尽力写回 mp3 标签）
//   - 锁定后重扫不再覆盖（loadTenant / startTenantScan 均应用 override）。
//   - 写回标签尽力而为：mp3 走 ID3，非 mp3 返回 warning 但锁定仍生效。
//   - 仅认本人索引中的 id，且文件必须在扫描目录内（与编辑标签一致的安全阀）。
// ---------------------------------------------------------------------------

export interface LockMetaResult {
  track: TrackInfo
  override: MetaOverride
  tagWrite: { ok: boolean, reason?: string }
  warning?: string
}

/** 锁定曲目的元数据字段：登记 SQLite 权威 → 尽力写回标签 → 更新内存索引。 */
export const lockTenantTrackMeta = async(rawUser: string, id: string, patch: MetaOverride): Promise<LockMetaResult> => {
  const t = loadTenant(rawUser)
  const tr = t.tracksById.get(String(id))
  if (!tr) throw new Error('曲目不存在')
  if (!ownerDirOf(rawUser, t, tr.filePath)) throw new Error('文件不在该用户曲库目录内')

  // 1) SQLite 登记人工确认值（权威，重扫不覆盖）
  const override = setOverride(rawUser, tr.id, patch)

  // 2) 尽力写回 mp3 标签（非 mp3 / 写失败不影响锁定生效）
  const tagWrite = writeTrackTags(tr.filePath, {
    title: patch.name,
    artist: patch.singer,
    album: patch.album,
    year: patch.year ?? undefined,
    trackNum: patch.trackNum,
  })

  // 3) 立即把锁定值反映到内存索引（无需等重扫）
  const single = applyOverrides([tr], { [tr.id]: override })[0]
  const st = fs.existsSync(tr.filePath) ? fs.statSync(tr.filePath) : null
  const next: TrackInfo = { ...tr, ...single, ...(st ? { size: st.size, mtime: Math.floor(st.mtimeMs) } : {}) }
  commitTracks(rawUser, t, t.tracks.map(x => x.id === tr.id ? next : x))

  return {
    track: next,
    override,
    tagWrite,
    ...(!tagWrite.ok ? { warning: tagWrite.reason } : {}),
  }
}

/** 清除曲目元数据锁定：删除权威记录并让索引回到解析值（需重扫或重载）。 */
export const unlockTenantTrackMeta = (rawUser: string, id: string): boolean => removeOverride(rawUser, String(id))

/** 读取曲目当前锁定值（无锁定返回 null）。 */
export const getTenantTrackMetaOverride = (rawUser: string, id: string): MetaOverride | null =>
  getOverride(rawUser, String(id)) ?? null

/** 候选预览：多来源只读候选（目录/文件名/内嵌标签），不改文件、不写索引。 */
export const getTenantTrackMetaCandidates = async(rawUser: string, id: string) => {
  const tr = loadTenant(rawUser).tracksById.get(String(id))
  if (!tr || !ownerDirOf(rawUser, loadTenant(rawUser), tr.filePath)) throw new Error('曲目不存在或不在曲库目录内')
  return buildMetaCandidates(tr.filePath, tr.relPath)
}

/** 触发该用户的扫描（若已在扫描则忽略） */
export const startTenantScan = (rawUser: string): { accepted: boolean, reason?: string, scanState: ScanState } => {
  const t = loadTenant(rawUser)
  if (t.scanState.scanning) return { accepted: false, reason: '扫描正在进行中', scanState: t.scanState }
  if (!t.settings.dirs.length) return { accepted: false, reason: '请先为该用户配置已授权的扫描目录', scanState: t.scanState }
  let dirs: string[]
  try { dirs = validateTenantDirs(rawUser, [...t.settings.dirs]) }
  catch (err: any) { return { accepted: false, reason: err?.message ?? '扫描目录未获授权', scanState: t.scanState } }
  const revision = t.revision
  const scan = async(): Promise<void> => {
    try {
      const scanned = await runScanWithState(dirs, t.tracksById, t.scanState, true)
      if (tenants.get(rawUser) !== t || t.revision !== revision) throw new Error('扫描期间曲库设置或索引已变更，请重新扫描')
      // 扫描可能跨越目录下线或授权撤销，再次校验后才允许替换整份快照。
      validateTenantDirs(rawUser, dirs)
      // B1：重扫结果合并人工锁定值后再提交——这是「重扫不覆盖人工确认值」的关键。
      // 注意用当前用户的锁定表即时读取，避免缓存漂移。
      const result = applyOverrides(scanned, listOverrides(rawUser))
      applyCoverFlags({ ...t, tracks: result })
      commitTracks(rawUser, t, result, Date.now())
    } catch (err) {
      t.scanState.error = (err as Error)?.message ?? String(err)
    } finally {
      t.scanState.scanning = false
      t.scanState.finishedAt = Date.now()
    }
    if (!t.scanState.error && t.settings.coverAuto) {
      for (const hook of scanDoneHooks) {
        try { hook(rawUser) } catch { /* 单个钩子失败不影响扫描结果 */ }
      }
    }
  }
  void scan()
  return { accepted: true, scanState: t.scanState }
}

export const getTenantScanState = (rawUser: string): ScanState & { scannedAt: number, trackCount: number } => {
  const t = loadTenant(rawUser)
  return { ...t.scanState, scannedAt: t.scannedAt, trackCount: t.tracks.length }
}

/** 供 grouping.ts 使用：返回 (tracks, scannedAt, maxMtime) 三元组，作为缓存键基础 */
export const tenantGroupingSeed = (rawUser: string): { tracks: TrackInfo[], scannedAt: number, maxMtime: number } => {
  const t = loadTenant(rawUser)
  const tracks = t.tracks.filter(tr => isTenantPathAuthorized(rawUser, tr.filePath))
  return { tracks, scannedAt: t.scannedAt, maxMtime: t.maxMtime }
}

// 用户删除时的清理（保留文件，仅清内存）
export const removeTenant = (rawUser: string): boolean => {
  dropTenant(rawUser)
  // 文件不删，避免下次登录丢数据；如需硬删请走 admin 端点
  return true
}

// ---------------------------------------------------------------------------
// 目录安全：给前端提示可用系统授权目录（复用 admin/library 的实现，此处不重复）
// ---------------------------------------------------------------------------

export { DATA_KEY as TENANT_DATA_KEY }
