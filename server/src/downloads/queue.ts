// ---------------------------------------------------------------------------
// 在线下载队列（MVP）
//   移植 daoyin（盗音）下载能力的最小内核：搜索 → 入队 → 多源并发下载 →
//   落盘到当前用户曲库目录 → 完成后可触发曲库扫描。
//   SQLite 持久化任务、容量预占及待发布文件；媒体继续存于曲库磁盘。
//   SSE：/web/api/downloads/events 实时推送任务状态变更
// ---------------------------------------------------------------------------

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { resolveCover, fetchLyricFor, writeAudioTags } from './tags'
import { onlineResolvePlayUrl, onlineSearch, onlineAudioExt, onlineDownloadReferer, onlineSources, onlineUrlNeedsDecrypt, onlineDecryptStream } from '@/online'
import type { OnlineItem } from '@/online/kw'
import { getSettings } from '@/library'
import { getTenantSettings, startTenantScan, validateTenantDirs, isTenantPathAuthorized } from '@/library/tenant'
import { runScan } from '@/library/scan'
import { getQuota, getDiskUsedBytes, computeEffectiveGb } from '@/user/quota'
import { findRegisteredUser } from '@/user/register'
import { getDb, withTransaction } from '@/db'
import { deleteReservationWithinTransaction, hasReservation, reservedBytesForTask, setReservationWithinTransaction } from '@/db/reservation'
import {
  activeTaskExists, deletePublication, deleteTask, findTask, getPublication, importLegacyDownloads,
  readTasks, recordDownloadFile, savePublication, storeTask, type Publication,
} from '@/db/downloads'

export interface DownloadTask {
  id: string
  userName: string
  source: string       // kw | wy | mg | soda
  rid: string
  name: string
  singer: string
  album: string
  duration: number
  pic: string
  status: 'pending' | 'downloading' | 'done' | 'failed' | 'skipped'
  filePath?: string
  size: number
  bytes: number         // 已下载字节
  url?: string          // 直链缓存（避免每次重试重取）
  attempts: number
  maxAttempts: number
  retryAt: number       // 指数退避：下次可重试时间戳
  requiredBytes?: number // 上轮实际需要的容量，重试前按此值预占
  error?: string
  createdAt: number
  startedAt: number
  finishedAt: number
}

const MAX_TASKS = 200
const MAX_ATTEMPTS = 3
const CONCURRENCY = 3
const MAX_BYTES = 80 * 1024 * 1024

const running = new Map<string, DownloadTask>()
const isActive = (task: DownloadTask): boolean =>
  task.status === 'pending' || task.status === 'downloading' || running.has(task.id)

const GB_BYTES = 1024 * 1024 * 1024
const estimateBytes = (durationMs: number): number =>
  durationMs > 0 ? Math.round((durationMs / 1000) * 320 * 1024 / 8) : 3 * 1024 * 1024

/** 调用方须持有 SQLite 写事务，确保磁盘计量和预占更新与任务变更串行。 */
const reserveForTask = (task: DownloadTask, bytes = task.requiredBytes ?? estimateBytes(task.duration)): boolean => {
  const reg = findRegisteredUser(task.userName)
  const quotaGb = reg ? computeEffectiveGb(reg.registrationYear, reg.maxGb) : 1
  return setReservationWithinTransaction(task.id, task.userName, bytes, getDiskUsedBytes(task.userName), Math.floor(quotaGb * GB_BYTES)).ok
}
let loopTimer: NodeJS.Timeout | undefined
const subs = new Set<(t: DownloadTask) => void>()

const notify = (t: DownloadTask): void => {
  for (const cb of subs) {
    try { cb(t) } catch {}
  }
}

// ---------- 下载目录解析 ----------
// 优先级：租户配置 > 用户专属目录 > 全局配置 > dataPath/library
// 用户注册时自动创建 dataPath/library/<username>，无需手动设置
const dirForUser = (userName: string): string => {
  // 仅允许当前租户专属目录或 fnOS 明确授权目录作为下载目标。
  const tenant = getTenantSettings(userName)
  if (tenant.dirs.length) return validateTenantDirs(userName, [tenant.dirs[0]])[0]
  // 用户专属下载目录（注册时自动创建）
  const userDir = path.join(global.lx.dataPath, 'library', userName)
  ensureDir(userDir)
  if (!isTenantPathAuthorized(userName, userDir)) throw new Error('用户专属下载目录未获授权或不可用')
  return userDir
}

const ensureDir = (dir: string): void => {
  fs.mkdirSync(dir, { recursive: true })
}

const safeName = (s: string, max = 120): string => {
  const clean = (s || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().substring(0, max)
  return clean === '.' || clean === '..' ? '_' : clean
}

const targetPath = (dir: string, task: DownloadTask): string => {
  // 落盘结构：<下载根>/<歌手>/<专辑>/<曲名>.<ext>，与曲库扫描目录结构一致，
  // 扫描后自动按歌手/专辑分类；缺歌手或专辑时退化为根目录散文件。
  // 扩展名按源声明：汽水免登录档位是 m4a，其余源沿用 mp3。
  const ext = onlineAudioExt(task.source)
  // 曲名里可能自带扩展名（文本导入等），先剥掉避免出现 xxx.m4a.m4a
  const name = (safeName(task.name).replace(/\.(mp3|m4a|flac|aac|wav|ogg|opus)$/i, '') || safeName(task.rid) || 'unknown').replace(/^\.+/, '_')
  const album = safeName(task.album)
  const singer = safeName(task.singer)
  const sub = [singer, album].filter(Boolean)
  const file = name + '.' + ext
  return sub.length ? path.join(dir, ...sub, file) : path.join(dir, file)
}

// ---------- 文件发布与重启恢复 ----------
const lstat = (file: string): fs.BigIntStats | undefined => {
  try { return fs.lstatSync(file, { bigint: true }) }
  catch (err: any) { if (err.code !== 'ENOENT') throw err }
}

const completedFileExists = (task: DownloadTask): boolean => {
  if (task.status !== 'done' || !task.filePath || !isTenantPathAuthorized(task.userName, task.filePath)) return false
  try { return lstat(task.filePath)?.isFile() === true } catch { return false }
}

const syncPath = (file: string, mode: 'r' | 'r+'): void => {
  const fd = fs.openSync(file, mode)
  try { fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
}

/** 同步目录项；不可访问的祖先目录视为文件系统授权边界，返回 false */
const syncDirEntryIfAllowed = (dir: string): boolean => {
  try {
    syncPath(dir, 'r')
    return true
  } catch (err: any) {
    if (err.code === 'EACCES' || err.code === 'EPERM') return false
    throw err
  }
}

const syncDirectories = (dir: string): void => {
  if (process.platform === 'win32') return
  // 同步新建的歌手/专辑等目录及其可访问祖先的目录项。
  // fnOS 将卷根（如 /vol2）设为 0000，仅通过授权目录向包用户开放子目录；
  // 卷根不可 open，不能因此中断下载发布。下载目录本身必须可同步，真实错误仍抛出。
  syncPath(dir, 'r')
  for (;;) {
    const parent = path.dirname(dir)
    if (parent === dir) return
    let sameDev: boolean
    try {
      sameDev = fs.statSync(parent).dev === fs.statSync(dir).dev
    } catch (err: any) {
      if (err.code === 'EACCES' || err.code === 'EPERM') return
      throw err
    }
    if (!sameDev || !syncDirEntryIfAllowed(parent)) return
    dir = parent
  }
}

const authorizedPublication = (task: DownloadTask, p: Publication): boolean =>
  path.isAbsolute(p.target_path) && path.dirname(p.temp_path) === path.dirname(p.target_path) &&
  /^\.gusi-[a-f0-9]{24}\.[a-z0-9]+\.part$/.test(path.basename(p.temp_path)) &&
  isTenantPathAuthorized(task.userName, path.dirname(p.target_path))

const cleanTemp = (task: DownloadTask, p: Publication): void => {
  if (!authorizedPublication(task, p)) return
  try { fs.unlinkSync(p.temp_path) }
  catch (err: any) { if (err.code !== 'ENOENT') throw err }
}

const scanCompleted = (userName: string): void => {
  try {
    const r = startTenantScan(userName)
    if (!r.accepted && r.reason && r.reason !== '扫描正在进行中') {
      const g = getSettings()
      if (g.dirs.length) void runScan(g.dirs, new Map()).catch(() => void 0)
    }
  } catch { /* 扫描和下载完成独立 */ }
}

class DownloadQuotaError extends Error {
  constructor(readonly requiredBytes: number) {
    super('网盘容量不足（实际下载大小超过可用配额）')
  }
}

const failTask = (task: DownloadTask, msg: string, permanent = false, requiredBytes?: number): void => {
  const failed = permanent || task.attempts >= task.maxAttempts
  const next: DownloadTask = {
    ...task,
    status: failed ? 'failed' : 'pending',
    error: msg,
    url: undefined,
    bytes: 0,
    requiredBytes: requiredBytes ?? task.requiredBytes,
    finishedAt: failed ? Date.now() : 0,
    retryAt: failed ? 0 : Date.now() + Math.min(60_000, 1000 * Math.pow(2, task.attempts - 1)),
  }
  withTransaction(() => {
    storeTask(next)
    deletePublication(task.id)
    if (failed || requiredBytes !== undefined) deleteReservationWithinTransaction(task.id)
  })
  running.delete(task.id)
  notify(next)
}

const finishPublication = (task: DownloadTask, p: Publication): void => {
  if (!authorizedPublication(task, p)) {
    failTask(task, '下载目标目录未获授权', true)
    return
  }
  const staged = lstat(p.temp_path)
  if (!staged?.isFile() || staged.size !== BigInt(p.size)) {
    cleanTemp(task, p)
    failTask(task, '下载暂存文件缺失或大小不符', true)
    return
  }
  try { fs.linkSync(p.temp_path, p.target_path) }
  catch (err: any) {
    if (err.code !== 'EEXIST') {
      cleanTemp(task, p)
      failTask(task, '无法独占发布下载文件：' + (err.message || err.code), true)
      return
    }
    const existing = lstat(p.target_path)
    if (!existing?.isFile() || existing.dev !== staged.dev || existing.ino !== staged.ino) {
      cleanTemp(task, p)
      failTask(task, '下载目标已存在，未覆盖原文件', true)
      return
    }
  }
  syncDirectories(path.dirname(p.target_path))
  const done: DownloadTask = {
    ...task, status: 'done', filePath: p.target_path, size: p.size, bytes: p.size,
    error: p.warning ?? undefined, url: undefined, finishedAt: Date.now(), retryAt: 0,
  }
  withTransaction(() => {
    storeTask(done)
    recordDownloadFile(task.userName, p.target_path)
    deleteReservationWithinTransaction(task.id)
  })
  // 完成行先提交；清理中断时可按已完成任务的发布记录继续删除暂存文件。
  cleanTemp(task, p)
  deletePublication(task.id)
  running.delete(task.id)
  notify(done)
  scanCompleted(task.userName)
}

// ---------- 主下载 ----------
const growReservation = (task: DownloadTask, bytes: number): void => {
  if (bytes <= reservedBytesForTask(task.id)) return
  if (!withTransaction(() => reserveForTask(task, bytes))) throw new DownloadQuotaError(bytes)
}

const fetchToTemp = async (task: DownloadTask, url: string, tmp: string): Promise<number> => {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(new Error('下载超时')), Number(process.env.GS_DOWNLOAD_TIMEOUT_MS) || 120_000)
  try {
    const resp = await fetch(url, {
      redirect: 'follow', signal: ctl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept': '*/*',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        'Referer': url.includes('kuwo') ? 'https://www.kuwo.cn/'
                  : url.includes('126.net') || url.includes('music.163.com') ? 'https://music.163.com/'
                  : onlineDownloadReferer(task.source),
      },
    })
    if (!resp.ok) throw new Error('上游返回 ' + resp.status)
    const length = Number(resp.headers.get('content-length'))
    if (length > MAX_BYTES) throw new Error('文件超过大小上限')
    if (!resp.body) throw new Error('上游返回空 body')
    if (length > 0) growReservation(task, length)

    // 需要整包变换（汽水加密流解密）时：先收齐整包 → 变换 → 一次性写盘。
    // 解密要读 moov 里的样本表 + senc，必须拿到完整文件，无法流式。
    const transform = downloadTransformFor(task.source, url)
    if (transform) {
      const chunks: Buffer[] = []
      let received = 0
      const reader = resp.body.getReader()
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          if (!value?.length) continue
          const next = received + value.length
          if (next > MAX_BYTES) throw new Error('超出大小上限')
          chunks.push(Buffer.from(value))
          received = next
          growReservation(task, next)
          task.bytes = received
        }
      } finally {
        reader.releaseLock()
      }
      if (received <= 0) throw new Error('下载内容为空')
      const out = await fs.promises.open(tmp, 'wx', 0o600)
      try {
        await out.writeFile(transform(Buffer.concat(chunks), url))
      } finally {
        await out.close()
      }
      task.bytes = received
      return received
    }

    const out = await fs.promises.open(tmp, 'wx', 0o600)
    let received = 0
    const reader = resp.body.getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value?.length) continue
        const next = received + value.length
        if (next > MAX_BYTES) throw new Error('超出大小上限')
        growReservation(task, next)
        await out.writeFile(value)
        received = next
        task.bytes = received
      }
    } finally {
      reader.releaseLock()
      await out.close()
    }
    if (received <= 0) throw new Error('下载内容为空')
    return received
  } finally {
    clearTimeout(timer)
    ctl.abort()
  }
}

/**
 * 该下载任务是否需要「整包落盘前变换」，需要则返回变换函数，否则返回 null（走流式路径）。
 * 目前只有汽水加密流（直链带 #soda-auth= 密钥）需要整包解密。
 */
const downloadTransformFor = (
  source: string,
  url: string,
): ((buf: Buffer, fullUrl: string) => Buffer) | null => {
  if (!onlineUrlNeedsDecrypt(source, url)) return null
  return (buf, fullUrl) => onlineDecryptStream(buf, fullUrl)
}

const tagTempFile = async (task: DownloadTask, p: Publication, received: number): Promise<string | null> => {
  if (!p.target_path.toLowerCase().endsWith('.mp3')) return null
  const meta = {
    name: task.name, singer: task.singer, album: task.album,
    duration: task.duration, source: task.source, rid: task.rid,
  }
  let warning: string | null = null
  try {
    const [cover, lyric] = await Promise.all([resolveCover(meta, task.pic), fetchLyricFor(meta)])
    const result = writeAudioTags(p.temp_path, meta, cover, lyric)
    if (result.error) warning = '标签写入失败：' + result.error
  } catch (err) { warning = '标签写入失败：' + (err as Error).message }
  if (!warning && task.duration > 1000 && received < task.duration / 1000 * 16000 * 0.55) {
    warning = `疑似试听片段（约 ${Math.round(received / 16000)}s / 源标注 ${Math.round(task.duration / 1000)}s）`
  }
  return warning
}

const downloadTask = async (task: DownloadTask): Promise<void> => {
  let publication: Publication | undefined
  try {
    const target = targetPath(dirForUser(task.userName), task)
    const parent = path.dirname(target)
    ensureDir(parent)
    if (!isTenantPathAuthorized(task.userName, parent)) throw new Error('下载目标目录未获授权')
    if (lstat(target)) {
      failTask(task, '下载目标已存在，未覆盖原文件', true)
      return
    }
    const tempPath = path.join(parent, `.gusi-${crypto.randomBytes(12).toString('hex')}${path.extname(target)}.part`)
    publication = { task_id: task.id, temp_path: tempPath, target_path: target, size: 0, warning: null }
    savePublication(publication)
    const url = await onlineResolvePlayUrl(task.source, task.rid, undefined, { expectedDurationMs: task.duration, cache: true })
    const received = await fetchToTemp(task, url, tempPath)
    publication.warning = await tagTempFile(task, publication, received)
    const stat = fs.statSync(tempPath)
    if (stat.size <= 0 || stat.size > MAX_BYTES) throw new Error('文件大小超出允许范围')
    syncPath(tempPath, 'r+')
    syncDirectories(parent)
    const ready = { ...publication, size: stat.size }
    withTransaction(() => {
      if (!reserveForTask(task, ready.size)) throw new DownloadQuotaError(ready.size)
      savePublication(ready)
    })
    publication = ready
  } catch (err) {
    if (publication) cleanTemp(task, publication)
    failTask(task, (err as Error).message, false, err instanceof DownloadQuotaError ? err.requiredBytes : undefined)
    return
  }
  // 发布后若同步或提交失败，保留意图与暂存文件供下次恢复。
  finishPublication(task, publication)
}

// ---------- 队列调度 ----------
const tick = async (): Promise<void> => {
  if (running.size >= CONCURRENCY) return
  for (const row of readTasks()) {
    if (running.size >= CONCURRENCY) break
    if (running.has(row.id)) continue
    if (row.status === 'downloading') {
      recoverTask(row)
      continue
    }
    if (row.status !== 'pending' || row.retryAt > Date.now()) continue
    const task = withTransaction(() => {
      const current = findTask(row.id)
      if (!current || current.status !== 'pending') return undefined
      if (!hasReservation(current.id) && !reserveForTask(current)) {
        const failed: DownloadTask = { ...current, status: 'failed', error: '网盘容量不足，未能重新预占', finishedAt: Date.now() }
        storeTask(failed)
        return failed
      }
      const next: DownloadTask = {
        ...current, status: 'downloading', startedAt: Date.now(), attempts: current.attempts + 1,
        bytes: 0, retryAt: 0, error: undefined, url: undefined,
      }
      storeTask(next)
      return next
    })
    if (!task) continue
    if (task.status === 'failed') {
      notify(task)
      continue
    }
    running.set(task.id, task)
    notify(task)
    void downloadTask(task).catch(err => {
      console.error('[downloads] worker failed:', err)
    }).finally(() => { running.delete(task.id) })
  }
}

const loop = (): void => {
  void tick().catch(err => console.error('[downloads] tick failed:', err))
}

// ---------- 公开 API ----------
export const subscribe = (cb: (t: DownloadTask) => void): (() => void) => {
  subs.add(cb)
  return () => { subs.delete(cb) }
}

const withProgress = (task: DownloadTask): DownloadTask => {
  const current = running.get(task.id)
  return current && task.status === 'downloading' ? { ...task, bytes: current.bytes } : task
}

export const listTasks = (userName?: string): DownloadTask[] => {
  importLegacyDownloads()
  return readTasks(userName).map(withProgress)
}

export const getTask = (id: string): DownloadTask | undefined => {
  importLegacyDownloads()
  const task = findTask(id)
  return task && withProgress(task)
}

export const removeTask = (id: string): boolean => {
  importLegacyDownloads()
  return withTransaction(() => {
    const task = findTask(id)
    if (!task || task.status === 'downloading' || running.has(id)) return false
    const publication = getPublication(id)
    if (publication) cleanTemp(task, publication)
    deletePublication(id)
    deleteReservationWithinTransaction(id)
    deleteTask(id)
    return true
  })
}

/** 从队列移除（可选同时删除本地物理文件） */
export const removeTaskWithFile = (id: string, deleteFile: boolean): { ok: boolean, deletedFile?: string, reason?: string } => {
  const t = getTask(id)
  if (!t) return { ok: false, reason: '任务不存在' }
  if (t.status === 'downloading' || running.has(t.id)) return { ok: false, reason: '下载中的任务不可操作' }
  let deletedFile: string | undefined
  if (deleteFile && t.filePath && t.status === 'done' && isTenantPathAuthorized(t.userName, t.filePath)) {
    try {
      fs.unlinkSync(t.filePath)
      deletedFile = t.filePath
    } catch (err) {
      return { ok: false, reason: (err as Error).message }
    }
  }
  return { ok: removeTask(id), deletedFile }
}

export const retryTask = (id: string): DownloadTask | undefined => {
  importLegacyDownloads()
  const next = withTransaction(() => {
    const task = findTask(id)
    if (!task || isActive(task) || activeTaskExists(task.userName, task.source, task.rid)) return undefined
    if (completedFileExists(task)) return task
    if (!reserveForTask(task)) return undefined
    const publication = getPublication(id)
    if (publication) cleanTemp(task, publication)
    deletePublication(id)
    const pending: DownloadTask = {
      ...task, status: 'pending', attempts: 0, startedAt: 0, finishedAt: 0, bytes: 0, size: 0,
      retryAt: 0, url: undefined, error: undefined, filePath: undefined,
    }
    storeTask(pending)
    return pending
  })
  if (next?.status === 'pending') notify(next)
  return next
}

/** 批量操作：返回每项处理结果 */
export const batchOperate = (ids: string[], op: 'remove' | 'retry' | 'delete-file', userName: string): { ok: number, skipped: number, deletedFiles: string[], details: { id: string, ok: boolean, reason?: string }[] } => {
  const out: { id: string, ok: boolean, reason?: string, deletedFile?: string }[] = []
  let ok = 0
  let skipped = 0
  const deletedFiles: string[] = []
  for (const id of ids.slice(0, 100)) {
    const t = getTask(id)
    if (!t || t.userName !== userName) {
      out.push({ id, ok: false, reason: '不存在或不属于当前用户' })
      skipped++
      continue
    }
    if (t.status === 'downloading') {
      out.push({ id, ok: false, reason: '下载中不可操作' })
      skipped++
      continue
    }
    if (op === 'remove') {
      const r = removeTaskWithFile(id, false)
      out.push({ id, ok: r.ok, reason: r.reason })
      r.ok ? ok++ : skipped++
    } else if (op === 'retry') {
      const t2 = retryTask(id)
      out.push({ id, ok: !!t2 })
      t2 ? ok++ : skipped++
    } else if (op === 'delete-file') {
      if (t.status === 'done' && t.filePath && isTenantPathAuthorized(t.userName, t.filePath) && lstat(t.filePath)?.isFile()) {
        try {
          fs.unlinkSync(t.filePath)
          deletedFiles.push(t.filePath)
          out.push({ id, ok: true, deletedFile: t.filePath })
          ok++
        } catch (e: any) {
          out.push({ id, ok: false, reason: e?.message || '删除文件失败' })
          skipped++
        }
      } else {
        out.push({ id, ok: false, reason: '任务未下载或文件不存在' })
        skipped++
      }
    }
  }
  return { ok, skipped, deletedFiles, details: out.map(({ id, ok, reason }) => ({ id, ok, reason })) }
}

/** 入队下载：接受搜索结果的 (source, id, name, singer, intervalMs, pic) */
export const enqueue = async (userName: string, item: Pick<OnlineItem, 'source' | 'id' | 'name' | 'singer' | 'intervalMs' | 'pic'> & { album?: string }): Promise<{ accepted: boolean, task?: DownloadTask, reason?: string }> => {
  if (!item.id) return { accepted: false, reason: 'id 缺失' }
  if (!item.source) return { accepted: false, reason: 'source 缺失' }
  // 元数据兜底：客户端只传 {source, id} 时，通过搜索自动补齐 name/singer/pic
  if (!item.name && !item.singer) {
    try {
      const r = await onlineSearch(item.source, item.id, 1, 20)
      const hit = r.list.find(x => x.id === item.id) || r.list[0]
      if (hit) {
        item.name = hit.name || ''
        item.singer = hit.singer || ''
        item.intervalMs = Number(hit.intervalMs) || 0
        item.pic = hit.pic || ''
      }
    } catch { /* 忽略：保持原样入队，文件名会回退到 rid */ }
  }
  importLegacyDownloads()
  const task: DownloadTask = {
    id: crypto.randomBytes(8).toString('hex'),
    userName,
    source: item.source,
    rid: item.id,
    name: (item.name || '').substring(0, 160),
    singer: (item.singer || '').substring(0, 120),
    album: (item.album || '').substring(0, 120),
    duration: Number(item.intervalMs) || 0,
    pic: item.pic || '',
    status: 'pending',
    size: 0,
    bytes: 0,
    attempts: 0,
    maxAttempts: MAX_ATTEMPTS,
    retryAt: 0,
    createdAt: Date.now(),
    startedAt: 0,
    finishedAt: 0,
  }
  const result = withTransaction(() => {
    if (activeTaskExists(userName, item.source, item.id)) {
      return { accepted: false, reason: '该曲目已在下载队列中' }
    }
    const completed = readTasks(userName).find(row => row.source === task.source && row.rid === task.rid && completedFileExists(row))
    if (completed) return { accepted: true, task: completed }
    if (Number(getDb().prepare('SELECT COUNT(*) AS count FROM download_tasks').get()?.count) >= MAX_TASKS) {
      return { accepted: false, reason: '队列已满（最多 ' + MAX_TASKS + ' 项）' }
    }
    if (!reserveForTask(task)) {
      const quota = getQuota(userName)
      return { accepted: false, reason: '网盘容量不足：已用 ' + (quota.usedBytes / GB_BYTES).toFixed(2) + 'GB / 配额 ' + quota.effectiveGb + 'GB' }
    }
    storeTask(task)
    return { accepted: true, task }
  })
  if (result.task === task) {
    notify(task)
    loop()
    return { accepted: true, task: getTask(task.id) }
  }
  return result
}

/** 批量入队 */
export const enqueueMany = async (userName: string, items: (Pick<OnlineItem, 'source' | 'id' | 'name' | 'singer' | 'intervalMs' | 'pic'> & { album?: string })[]): Promise<{ accepted: number, skipped: number, tasks: DownloadTask[], reasons: { index: number, name: string, reason: string }[] }> => {
  let accepted = 0
  let skipped = 0
  const out: DownloadTask[] = []
  const reasons: { index: number, name: string, reason: string }[] = []
  for (let i = 0; i < items.length; i++) {
    if (out.length >= MAX_TASKS) {
      const it = items[i]
      reasons.push({ index: i, name: it.name || it.id, reason: '队列已满' })
      skipped++
      continue
    }
    const it = items[i]
    const r = await enqueue(userName, it)
    if (r.accepted && r.task) { accepted++; out.push(r.task) }
    else {
      skipped++
      if (r.reason) reasons.push({ index: i, name: it.name || it.id, reason: r.reason })
    }
  }
  return { accepted, skipped, tasks: out, reasons }
}

/**
 * 解析歌单文本，逐行搜索在线源并批量入队。
 * 支持的分隔符（按优先级）：
 *   1. \t（tab）：歌手\t曲名[可选：版本]
 *   2. "-"（中/英）：歌手 - 曲名
 *   3. "-"、" - "、"–"、" — "
 * 每行可包含可选的版本备注（括号内容/竖线后），搜索时只取歌手+曲名，
 * 版本备注用于在候选中优先匹配（如 "周杰伦 - 晴天 - 稻香Live"）。
 * 一行一个任务，最多 parseBatch 返回前 MAX_TASKS 条。
 */
const splitPlaylistLine = (raw: string): { singer: string, name: string, note: string } => {
  const line = (raw || '').trim()
  if (!line) return { singer: '', name: '', note: '' }
  // 优先 tab
  if (line.includes('\t')) {
    const parts = line.split('\t').map(s => s.trim())
    const singer = parts[0] || ''
    const name = parts[1] || ''
    const note = parts.slice(2).join(' ')
    return { singer, name, note }
  }
  // "歌手 - 曲名"（- 前后可有空格）
  const m = line.match(/^([^-\t–—]{1,40})\s*[-–—]\s*(.+)$/)
  if (m) {
    const singer = m[1].trim()
    const rest = m[2].trim()
    // rest 里可能又含 -（版本备注），取第一次 - 之后为 note
    const n = rest.match(/^([^-\t–—]{1,80})\s*[-–—]\s*(.+)$/)
    if (n) return { singer, name: n[1].trim(), note: n[2].trim() }
    return { singer, name: rest, note: '' }
  }
  // 纯曲名（没识别出歌手）
  return { singer: '', name: line, note: '' }
}

const SIMILARITY = (a: string, b: string): number => {
  if (!a || !b) return 0
  if (a === b) return 1
  const short = a.length <= b.length ? a : b
  const long = a.length <= b.length ? b : a
  if (long.includes(short) && short.length >= 2) return 0.9
  // 字符交集比
  const setA = new Set(short)
  let hits = 0
  for (const c of setA) if (long.includes(c)) hits++
  return hits / Math.max(short.length, 1)
}

export const parsePlaylistText = async (
  userName: string,
  text: string,
  source: string,
  opts?: { maxLines?: number },
): Promise<{
  accepted: number
  skipped: number
  notFound: { line: string, reason: string }[]
  tasks: DownloadTask[]
}> => {
  const maxLines = Math.min(opts?.maxLines ?? 50, 50)
  const rawLines = text.split(/\r?\n/)
  const lines: { singer: string, name: string, note: string, raw: string }[] = []
  for (const raw of rawLines) {
    const t = raw.trim()
    if (!t || t.startsWith('#') || t.startsWith('//')) continue
    const p = splitPlaylistLine(t)
    if (!p.name) continue
    lines.push({ ...p, raw: t })
    if (lines.length >= maxLines) break
  }

  const notFound: { line: string, reason: string }[] = []
  const hits: (Pick<OnlineItem, 'source' | 'id' | 'name' | 'singer' | 'intervalMs' | 'pic'> & { album?: string })[] = []

  for (const line of lines) {
    // 组装搜索关键词：歌手+曲名
    const kw = (line.singer + ' ' + line.name).trim()
    let list: OnlineItem[] = []
    try {
      const r = await onlineSearch(source, kw, 1, 20)
      list = r.list || []
    } catch (e: any) {
      notFound.push({ line: line.raw, reason: '搜索失败：' + (e?.message || 'unknown') })
      continue
    }
    if (!list.length) {
      // 降级：只搜曲名
      try {
        const r = await onlineSearch(source, line.name, 1, 20)
        list = r.list || []
      } catch { /* keep empty */ }
    }
    if (!list.length) {
      notFound.push({ line: line.raw, reason: '未找到匹配曲目' })
      continue
    }
    // 打分：singer 相似 × name 相似 + note 优先匹配（如果 note 命中曲名/版本）
    let best: { item: OnlineItem, score: number } | null = null
    for (const it of list) {
      let s = SIMILARITY(line.name, it.name) * 0.7
      s += SIMILARITY(line.singer, it.singer) * 0.3
      if (line.note) {
        if ((it.name || '').includes(line.note) || (it.singer || '').includes(line.note)) s += 0.15
      }
      if (!best || s > best.score) best = { item: it, score: s }
    }
    if (!best || best.score < 0.3) {
      notFound.push({ line: line.raw, reason: '匹配分数过低（' + best?.score.toFixed(2) + '）' })
      continue
    }
    const it = best.item
    hits.push({
      source: it.source || source,
      id: it.id,
      name: it.name || line.name,
      singer: it.singer || line.singer,
      album: it.album || '',
      intervalMs: Number(it.intervalMs) || 0,
      pic: it.pic || '',
    })
  }

  const r = await enqueueMany(userName, hits)
  return {
    accepted: r.accepted,
    skipped: r.skipped,
    notFound,
    tasks: r.tasks,
  }
}

export const stats = (userName?: string): { total: number, done: number, failed: number, pending: number, downloading: number, bytes: number } => {
  const list = userName ? listTasks(userName) : listTasks()
  const sum = { total: list.length, done: 0, failed: 0, pending: 0, downloading: 0, bytes: 0 }
  for (const t of list) {
    if (t.status === 'done') sum.done++
    else if (t.status === 'failed') sum.failed++
    else if (t.status === 'downloading') sum.downloading++
    else sum.pending++
    sum.bytes += t.size
  }
  return sum
}

// ---------- 搜索代理（复用现有 onlineSearch，为下载页统一入口） ----------
// ---------- 下载中心搜索（跨源聚合） ----------
//   不分平台：一次并发查询全部已启用源，按「歌名 + 歌手」归一化后合并去重，
//   同一首歌在多个平台都有时只出现一行，choices 里保留各平台的可选下载标识。
//   源优先级决定默认选中的下载源（有封面的优先，其次按 SRC_PRIORITY）。

export interface DownloadSearchChoice {
  source: string
  id: string
  intervalMs: number
  pic: string | null
  album: string
}

export interface DownloadSearchRow {
  key: string
  name: string
  singer: string
  album: string
  pic: string | null
  intervalMs: number
  source: string            // 当前选中的下载源
  id: string                // 当前选中源的播放标识
  choices: DownloadSearchChoice[]
}

export interface DownloadSearchResult {
  list: DownloadSearchRow[]
  total: number
  size: number
  perSource: { id: string; name: string; count: number; error?: string }[]
}

const SRC_PRIORITY = ['kw', 'wy', 'mg', 'soda']

/** 上游偶发返回 HTML 实体（如 `&nbsp;`），先解码再参与去重与显示，避免同一首歌被拆成两行 */
const decodeEntities = (s: unknown): string =>
  String(s ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCharCode(parseInt(d, 10)))

/**
 * 归一化文本：小写 + 去空白 + 去常见标点，用于跨源判断「同一首歌」。
 * stripBrackets 只对歌手字段开启：`周杰伦 (Jay Chou)` 要能和 `周杰伦` 合并；
 * 歌名不剥离括号，否则 `xxx（Live）` / `（精彩音乐汇）` 会被并进原版而丢失版本差异。
 */
export const normSearchText = (s: unknown, stripBrackets = false): string => {
  let t = String(s ?? '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
  if (stripBrackets) t = t.replace(/[（(【\[][^）)】\]]*[）)】\]]/g, '')
  return t.replace(/[·・.,，、;；:：!！?？'"’‘“”`~^&+*#@$%|/\\\-–—_]/g, '')
}

/** 合并去重的行标识（歌名 + 歌手） */
export const dlRowKey = (name: string, singer: string): string =>
  normSearchText(name) + '|' + normSearchText(singer, true)

const choiceRank = (c: DownloadSearchChoice): number => {
  const p = SRC_PRIORITY.indexOf(c.source)
  return (c.pic ? 0 : 10) + (p < 0 ? 9 : p)
}

export const searchForDownload = async (
  keyword: string,
  size = 20,
  onlySource?: string,
): Promise<DownloadSearchResult> => {
  const targets = onlineSources()
    .filter((s) => s.enabled && (!onlySource || s.id === onlySource))
  if (!targets.length) return { list: [], total: 0, size, perSource: [] }

  const settled = await Promise.all(targets.map(async (s) => {
    try {
      const r = await onlineSearch(s.id, keyword, 1, size)
      return { s, list: (r?.list ?? []) as OnlineItem[] }
    } catch (e) {
      return { s, list: [] as OnlineItem[], error: (e as Error).message }
    }
  }))

  const map = new Map<string, DownloadSearchRow>()
  const perSource: DownloadSearchResult['perSource'] = []
  for (const { s, list, error } of settled) {
    perSource.push({ id: s.id, name: s.name, count: list.length, ...(error ? { error } : {}) })
    for (const raw of list) {
      const it = {
        id: raw.id,
        name: decodeEntities(raw.name).replace(/\s+/g, ' ').trim(),
        singer: decodeEntities(raw.singer).replace(/\s+/g, ' ').trim(),
        album: decodeEntities(raw.album).replace(/\s+/g, ' ').trim(),
        intervalMs: raw.intervalMs || 0,
        pic: raw.pic ?? null,
      }
      const key = dlRowKey(it.name, it.singer)
      if (!key.replace('|', '')) continue
      const choice: DownloadSearchChoice = {
        source: s.id,
        id: it.id,
        intervalMs: it.intervalMs,
        pic: it.pic,
        album: it.album,
      }
      const cur = map.get(key)
      if (!cur) {
        map.set(key, {
          key,
          name: it.name,
          singer: it.singer,
          album: it.album,
          pic: it.pic,
          intervalMs: it.intervalMs,
          source: s.id,
          id: it.id,
          choices: [choice],
        })
      } else if (!cur.choices.some((c) => c.source === s.id)) {
        cur.choices.push(choice)
      }
    }
  }

  const list = Array.from(map.values())
  for (const row of list) {
    row.choices.sort((a, b) => choiceRank(a) - choiceRank(b))
    const best = row.choices[0]
    row.source = best.source
    row.id = best.id
    row.intervalMs = best.intervalMs
    if (!row.pic && best.pic) row.pic = best.pic
    if (!row.album && best.album) row.album = best.album
  }
  return { list, total: list.length, size, perSource }
}

// ---------- 生命周期 ----------
const recoverTask = (task: DownloadTask): void => {
  const publication = getPublication(task.id)
  if (task.status === 'downloading') {
    if (publication && publication.size > 0) {
      finishPublication(task, publication)
      return
    }
    if (publication) cleanTemp(task, publication)
    // 中断不是上游下载失败，不消耗重试次数。
    failTask({ ...task, attempts: Math.max(0, task.attempts - 1) }, '下载中断，任务重新排队')
  } else if (publication && !isActive(task)) {
    cleanTemp(task, publication)
    deletePublication(task.id)
    // 上次可能在提交 done 后、触发扫描前退出。
    if (task.status === 'done') scanCompleted(task.userName)
  }
}

export const initDownloads = (): void => {
  if (loopTimer) return
  importLegacyDownloads()
  withTransaction(() => getDb().exec(`
    DELETE FROM reservations WHERE NOT EXISTS (
      SELECT 1 FROM download_tasks
      WHERE download_tasks.id = reservations.task_id AND download_tasks.user_name = reservations.user_name
        AND status IN ('pending', 'downloading')
    )
  `))
  for (const task of readTasks()) {
    if (!running.has(task.id)) recoverTask(task)
  }
  loopTimer = setInterval(loop, 500)
  loopTimer.unref()
  loop()
}
