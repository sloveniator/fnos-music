// ---------------------------------------------------------------------------
// 第三方 JS 音源 —— 服务端承载管理器
//   每个已托管的第三方脚本 = 独立 worker（user-source-worker.ts），本模块负责：
//     - 脚本/元数据持久化：data/user-sources/{id}.js + data/user-sources/meta.json
//     - worker 生命周期：按需拉起、boot 等待、invoke 看门狗、失活重建、禁用终止
//     - capabilities 采集：脚本 send(inited,{sources}) 回报 → 元数据缓存
//     - 解析链导出：resolveFromUserSources(source,id,quality,extra) 依序尝试
//       启用且覆盖该平台的脚本，成功即返回直链（null = 无可尝试，交由内置/旧代理）
//   资源护栏（信任脚本但防失控）：单次 invoke 超时 → terminate 重建；请求体上限、
//   重定向上限在 worker 内；脚本环境无 require/process/eval/Function。
// ---------------------------------------------------------------------------
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { Worker } from 'node:worker_threads'
import { getSettings } from '@/library'
import { accessLog } from '@/utils/log4js'
import { probePlayableUrlDetail, pickBestAudioCandidate, type AudioCompleteState } from './probe'

// ============================== 类型 ==============================
export interface UserSourceMeta {
  id: string
  name: string
  enabled: boolean
  /** capabilities[platform] = actions 列表（脚本 inited 回报；未知为空对象） */
  capabilities: Record<string, string[]>
  /** 脚本最近一次 updateAlert 通告 */
  lastAlert?: { log?: string; updateUrl?: string }
  bytes: number
  updatedAt: number
  lastError?: string
  /** 脚本头部 @version 原文（洛雪生态约定，用于版本比较/升级提示） */
  version?: string
  /** 脚本头部 @description */
  description?: string
  /** 脚本头部 @author */
  author?: string
  /** 来源标记：手工添加为空；公开源仓库批量导入时为 "仓库名/目录" */
  origin?: string
}

export interface UserSourceStatus extends UserSourceMeta {
  status: 'ready' | 'boot' | 'dead' | 'cold'
  /** 最近日志尾部（调试图） */
  logTail: string[]
}

export interface UserSourceProbe {
  source: string
  id: string
  type?: string
}

const MAX_SCRIPT_BYTES = 700 * 1024
const BOOT_TIMEOUT = 10_000
const INVOKE_TIMEOUT = 20_000

// ============================== 内部状态 ==============================
const dir = (): string => {
  const p = path.join(global.lx.dataPath, 'user-sources')
  try { fs.mkdirSync(p, { recursive: true }) } catch { /* ignore */ }
  return p
}
const metaFile = (): string => path.join(dir(), 'meta.json')
const scriptFile = (id: string): string => path.join(dir(), safeId(id) + '.js')

let metas: UserSourceMeta[] | null = null
let writeTimer: ReturnType<typeof setTimeout> | null = null

const readJson = <T>(file: string): T | null => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T } catch { return null }
}

function ensureLoaded(): void {
  if (metas) return
  const raw = readJson<{ list: UserSourceMeta[] }>(metaFile())
  metas = raw && Array.isArray(raw.list) ? raw.list : []
}

function persistMeta(): void {
  if (!metas) return
  if (writeTimer) clearTimeout(writeTimer)
  writeTimer = setTimeout(() => {
    writeTimer = null
    try {
      const tmp = metaFile() + '.tmp'
      fs.writeFileSync(tmp, JSON.stringify({ list: metas }, null, 2), { mode: 0o600 })
      fs.renameSync(tmp, metaFile())
      try { fs.chmodSync(metaFile(), 0o600) } catch { /* ignore */ }
    } catch (e) { console.error('[user-source] persist meta failed', e) }
  }, 300)
}

export const safeId = (id: string): string => (id || '').replace(/[^A-Za-z0-9_-]/g, '').substring(0, 40)
export const isSafeId = (id: string): boolean => /^[A-Za-z0-9_-]{1,40}$/.test(id)

// ============================== 脚本头部元信息 ==============================
// 洛雪生态的自定义源普遍在文件头写注释块：@name / @version / @description / @author。
// 解析它，一是让后台能显示版本，二是让「公开源仓库批量升级」有版本可比。
export interface UserSourceScriptMeta {
  name?: string
  version?: string
  description?: string
  author?: string
}

const HEADER_SCAN_BYTES = 4000

export const parseScriptMeta = (script: string): UserSourceScriptMeta => {
  const head = String(script || '').slice(0, HEADER_SCAN_BYTES)
  const pick = (key: string): string | undefined => {
    const m = new RegExp('@' + key + '\\s*[:：]?\\s*([^\\r\\n*]+)', 'i').exec(head)
    if (!m) return undefined
    const v = m[1].replace(/\s+$/, '').trim()
    return v ? v.slice(0, 160) : undefined
  }
  const out: UserSourceScriptMeta = {}
  const name = pick('name')
  const version = pick('version')
  const description = pick('description')
  const author = pick('author')
  if (name) out.name = name
  if (version) out.version = version
  if (description) out.description = description
  if (author) out.author = author
  return out
}


// ============================== Worker 运行器 ==============================
interface Pending { resolve: (r: { ok: boolean; data?: any; error?: string; ms?: number }) => void; timer: ReturnType<typeof setTimeout> }

class SourceRunner {
  readonly id: string
  private worker: Worker | null = null
  private script: string | null = null
  private seq = 0
  private booted = false
  private deadError: string | null = null
  private inited = false
  capabilities: Record<string, string[]> = {}
  private pending = new Map<string, Pending>()
  logTail: string[] = []
  lastAlert: { log?: string; updateUrl?: string } | undefined
  private bootWaiters: Array<(ok: boolean, err?: string) => void> = []

  constructor(meta: UserSourceMeta) {
    this.id = meta.id
    this.script = readScript(meta.id)
  }

  status(): 'ready' | 'boot' | 'dead' | 'cold' {
    if (!this.worker) return this.script ? 'cold' : 'dead'
    if (this.deadError) return 'dead'
    return this.booted ? (this.inited ? 'ready' : 'boot') : 'boot'
  }

  info(): UserSourceStatus {
    return { id: this.id, name: '', enabled: false, capabilities: { ...this.capabilities }, bytes: 0, updatedAt: 0, status: this.status(), logTail: this.logTail.slice(-8), lastAlert: this.lastAlert }
  }

  private spawn(): void {
    const sourceId = this.id
    const script = this.script
    if (!script) { this.deadError = 'script file missing'; return }
    const workerFile = path.join(__dirname, 'user-source-worker.js')
    const useTs = !fs.existsSync(workerFile) && fs.existsSync(path.join(__dirname, 'user-source-worker.ts'))
    this.deadError = null
    this.inited = false
    this.booted = false
    const w = useTs
      ? new Worker(path.join(__dirname, 'user-source-worker.ts'), { execArgv: process.execArgv })
      : new Worker(workerFile)
    this.worker = w
    w.on('message', (m: any) => this.onMsg(m, sourceId))
    w.on('error', (e: Error) => {
      this.deadError = String((e && (e as any).message) || e)
      this.logTail.push('worker error: ' + this.deadError)
      if (this.logTail.length > 40) this.logTail.shift()
      this.failAll(this.deadError)
      this.cleanupWorker()
    })
    w.on('exit', (code) => {
      if (!this.deadError && code !== 0) this.deadError = 'worker exited (' + code + ')'
      this.failAll(this.deadError || 'worker exited')
      this.cleanupWorker()
    })
    w.postMessage({ t: 'loadSource', script, sourceId })
  }

  private cleanupWorker(): void {
    this.worker = null
    this.booted = false
    for (const f of this.bootWaiters) f(false, this.deadError || 'worker closed')
    this.bootWaiters = []
  }

  private failAll(err: string): void {
    for (const [k, p] of this.pending) {
      clearTimeout(p.timer)
      p.resolve({ ok: false, error: err })
      this.pending.delete(k)
    }
  }

  private onMsg(m: any, sourceId: string): void {
    if (!m || typeof m.t !== 'string') return
    switch (m.t) {
      case 'ready':
        // worker 启动完成（loadSource 尚未处理）；真正可服务见 scriptBooted
        break
      case 'scriptBooted':
        this.booted = true
        for (const f of this.bootWaiters) f(true)
        this.bootWaiters = []
        break
      case 'initedDone': {
        this.inited = true
        const caps: Record<string, string[]> = {}
        const srcs: Record<string, { actions?: string[]; qualitys?: string[]; type?: string }> = m.sources || {}
        for (const k of Object.keys(srcs)) {
          const a = srcs[k] && Array.isArray(srcs[k].actions) ? srcs[k].actions!.map(String) : []
          if (a.length) caps[k] = a
        }
        this.capabilities = caps
        this.logTail.push('inited: ' + JSON.stringify(caps))
        if (this.logTail.length > 40) this.logTail.shift()
        // 回报给管理者持久化（延迟合并写）
        updateCapabilities(sourceId, caps)
        break
      }
      case 'updateAlert':
        this.lastAlert = { log: m.log, updateUrl: m.updateUrl }
        this.logTail.push('updateAlert: ' + String(m.log || ''))
        if (this.logTail.length > 40) this.logTail.shift()
        updateCapabilities(sourceId, this.capabilities, this.lastAlert)
        break
      case 'log':
        this.logTail.push('[' + (m.level || 'log') + '] ' + String(m.msg || ''))
        if (this.logTail.length > 40) this.logTail.shift()
        break
      case 'sourceError':
        this.deadError = String(m.error || 'script error')
        this.logTail.push('sourceError: ' + this.deadError)
        if (this.logTail.length > 40) this.logTail.shift()
        // 脚本顶层抛错后无法再响应：终止重建等待下一次 invoke
        this.failAll(this.deadError)
        try { this.worker?.terminate() } catch { /* ignore */ }
        this.cleanupWorker()
        break
      case 'done': {
        const p = this.pending.get(m.requestKey)
        if (!p) return
        clearTimeout(p.timer)
        this.pending.delete(m.requestKey)
        p.resolve({ ok: !!m.ok, data: m.data, error: m.error, ms: m.ms })
        break
      }
      default:
        break
    }
  }

  ensureBoot(timeoutMs = BOOT_TIMEOUT): Promise<string | null> {
    if (this.worker && this.booted) return Promise.resolve(null)
    if (timeoutMs <= 0) return Promise.resolve('boot budget expired')
    if (!this.worker) {
      try {
        this.spawn()
      } catch (e) {
        this.deadError = String((e as Error).message || e)
        return Promise.resolve(this.deadError)
      }
    }
    return new Promise((resolve) => {
      const f = (ok: boolean, err?: string) => { clearTimeout(t); resolve(ok ? null : (err || 'boot failed')) }
      const t = setTimeout(() => {
        this.bootWaiters = this.bootWaiters.filter(waiter => waiter !== f)
        f(false, 'boot timeout')
      }, Math.min(BOOT_TIMEOUT, timeoutMs))
      this.bootWaiters.push(f)
    })
  }

  async invoke(source: string, action: string, info: Record<string, any>, timeoutMs = INVOKE_TIMEOUT, deadline?: number): Promise<{ ok: boolean; data?: any; error?: string; ms?: number }> {
    const bootErr = await this.ensureBoot(deadline === undefined ? BOOT_TIMEOUT : deadline - Date.now())
    if (bootErr || !this.worker || !this.booted) return { ok: false, error: bootErr || 'worker unavailable' }
    if (deadline !== undefined) {
      timeoutMs = Math.min(timeoutMs, deadline - Date.now())
      if (timeoutMs <= 0) return { ok: false, error: 'resolution budget expired during boot' }
    }
    const requestKey = (this.seq++).toString(36)
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestKey)
        // 看门狗：单次调用超时 → 掐断并重建，防止脚本把 server 拖死
        this.logTail.push('invoke timeout, worker recycled')
        if (this.logTail.length > 40) this.logTail.shift()
        try { this.worker?.terminate() } catch { /* ignore */ }
        this.cleanupWorker()
        resolve({ ok: false, error: 'invoke timeout (' + timeoutMs + 'ms), worker recycled' })
      }, timeoutMs)
      this.pending.set(requestKey, { resolve, timer })
      this.worker!.postMessage({ t: 'invoke', requestKey, source, action, info })
    })
  }

  kill(): void {
    try { this.worker?.terminate() } catch { /* ignore */ }
    this.worker = null
    this.booted = false
    this.deadError = null
  }
}

// ============================== 脚本文件存取 ==============================
export const readScript = (id: string): string | null => {
  try { return fs.readFileSync(scriptFile(id), 'utf8') } catch { return null }
}

// ============================== 管理者操作 ==============================
export const listUserSources = (): UserSourceStatus[] => {
  ensureLoaded()
  // 版本字段是后加的：老脚本首次列名单时补一次头部元信息，
  // 否则后台对它们永远显示不了版本，升级比较也无从谈起。
  if (backfillMetaFromScripts()) persistMeta()
  return metas!.map((m) => {
    const live = runners.get(m.id)
    const status = live ? live.status() : 'cold'
    const tail = live ? live.logTail.slice(-8) : []
    const liveCaps = live && Object.keys(live.capabilities).length ? live.capabilities : undefined
    return {
      ...m,
      capabilities: liveCaps || m.capabilities || {},
      status,
      logTail: tail,
      lastAlert: m.lastAlert || (live && live.lastAlert) || undefined,
    }
  })
}

/** 只对缺失字段的条目做一次头部补齐，返回是否有改动 */
function backfillMetaFromScripts(): boolean {
  if (!metas) return false
  let touched = false
  for (const m of metas) {
    if (m.version && m.description !== undefined && m.author !== undefined) continue
    const script = readScript(m.id)
    if (!script) continue
    const info = parseScriptMeta(script)
    if (info.version && !m.version) { m.version = info.version; touched = true }
    if (info.description !== undefined && m.description === undefined) { m.description = info.description; touched = true }
    if (info.author !== undefined && m.author === undefined) { m.author = info.author; touched = true }
  }
  return touched
}

export const getUserSource = (id: string): UserSourceMeta | undefined => {
  ensureLoaded()
  return metas!.find((m) => m.id === id)
}

export const saveUserSource = (input: { id?: string; name: string; script: string; enabled?: boolean; origin?: string }): { meta: UserSourceMeta; error?: string } => {
  ensureLoaded()
  const name = String(input.name ?? '').trim().substring(0, 80)
  const script = String(input.script ?? '')
  if (!name) return { meta: null as any, error: '缺少名称' }
  if (!script.trim()) return { meta: null as any, error: '脚本内容为空' }
  const bytes = Buffer.byteLength(script)
  if (bytes > MAX_SCRIPT_BYTES) return { meta: null as any, error: '脚本过大（>' + MAX_SCRIPT_BYTES + 'B）' }
  let id = safeId(input.id || '')
  if (!id) {
    const base = name.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').substring(0, 24) || 'src'
    id = base
    const used = new Set(metas!.map((m) => m.id))
    let n = 2
    while (used.has(id)) id = `${base}-${n++}`
  }
  if (!isSafeId(id)) return { meta: null as any, error: 'id 非法' }
  try {
    const file = scriptFile(id)
    const tmp = file + '.tmp'
    fs.writeFileSync(tmp, script, { mode: 0o600 })
    fs.renameSync(tmp, file)
    try { fs.chmodSync(file, 0o600) } catch { /* ignore */ }
  } catch (e) {
    return { meta: null as any, error: '写入脚本失败: ' + String((e as Error).message || e) }
  }
  const idx = metas!.findIndex((m) => m.id === id)
  const info = parseScriptMeta(script)
  const meta: UserSourceMeta = {
    id,
    name,
    enabled: idx >= 0 ? (input.enabled !== undefined ? !!input.enabled : metas![idx].enabled) : input.enabled !== undefined ? !!input.enabled : true,
    capabilities: idx >= 0 ? metas![idx].capabilities : {},
    bytes,
    updatedAt: Date.now(),
  }
  // 头部元信息：脚本里写了就以脚本为准（它才是「这个版本到底是谁」的权威），
  // 手工添加没写 @version 的脚本保留旧值，避免升级比较把版本抹掉。
  if (info.version) meta.version = info.version
  else if (idx >= 0 && metas![idx].version) meta.version = metas![idx].version
  if (info.description !== undefined) meta.description = info.description
  else if (idx >= 0 && metas![idx].description !== undefined) meta.description = metas![idx].description
  if (info.author !== undefined) meta.author = info.author
  else if (idx >= 0 && metas![idx].author !== undefined) meta.author = metas![idx].author
  const origin = String(input.origin ?? '').trim().substring(0, 120)
  if (origin) meta.origin = origin
  else if (idx >= 0 && metas![idx].origin) meta.origin = metas![idx].origin
  if (idx >= 0) metas![idx] = meta
  else metas!.push(meta)
  // 脚本变更 → 回收旧 worker，下次按需以新脚本重建
  const old = runners.get(id)
  if (old) { old.kill(); runners.delete(id) }
  const tmpOld = tempRunners.get(id)
  if (tmpOld) { tmpOld.kill(); tempRunners.delete(id) }
  persistMeta()
  return { meta }
}

export const deleteUserSource = (id: string): boolean => {
  ensureLoaded()
  const idx = metas!.findIndex((m) => m.id === id)
  if (idx < 0) return false
  getRunner(id)?.kill()
  dropRunner(id)
  metas!.splice(idx, 1)
  persistMeta()
  try { fs.unlinkSync(scriptFile(id)) } catch { /* ignore */ }
  return true
}

export const setUserSourceEnabled = async (id: string, enabled: boolean): Promise<{ ok: boolean; error?: string; capabilities?: Record<string, string[]> }> => {
  ensureLoaded()
  const m = metas!.find((x) => x.id === id)
  if (!m) return { ok: false, error: '源不存在' }
  m.enabled = !!enabled
  persistMeta()
  if (!enabled) {
    getRunner(id)?.kill()
    dropRunner(id)
    return { ok: true, capabilities: m.capabilities }
  }
  const script = readScript(id)
  if (!script) return { ok: false, error: '脚本文件缺失' }
  const r = getRunner(id)
  const bootErr = await r.ensureBoot()
  if (bootErr) return { ok: false, error: bootErr }
  // 部分音源要先异步向远端拉配置才会 send(inited)；给宽限，
  // 否则开启动作会抢在注册之前返回空 capabilities，看起来像"静默失败"。
  await waitInited(r, 8000)
  return { ok: true, capabilities: r.capabilities }
}

// 测试：可以是已保存的 id（默认探针），或一次性 name+script（临时起 worker）
export const testUserSource = async (input: { id?: string; name?: string; script?: string; probe?: UserSourceProbe }): Promise<{
  ok: boolean
  error?: string
  capabilities?: Record<string, string[]>
  url?: string
  ms?: number
}> => {
  const probe = input.probe || { source: '', id: '' }
  const source = String(probe.source || '').substring(0, 16)
  const pid = String(probe.id || '').substring(0, 128)
  const type = String(probe.type || '128k').substring(0, 16)
  if (!source || !pid) return { ok: false, error: '测活需提供 source 与歌曲 id' }

  let r: SourceRunner
  let tempMeta: UserSourceMeta | null = null
  if (input.id) {
    ensureLoaded()
    const m = metas!.find((x) => x.id === safeId(input.id!))
    if (!m) return { ok: false, error: '源不存在' }
    r = getRunner(m.id)
    if (!readScript(m.id)) return { ok: false, error: '脚本文件缺失' }
  } else {
    // 未保存草稿：临时 worker，测完即弃
    tempMeta = {
      id: '__test_' + crypto.randomBytes(4).toString('hex'),
      name: input.name || 'test',
      enabled: false,
      capabilities: {},
      bytes: Buffer.byteLength(input.script || ''),
      updatedAt: Date.now(),
    }
    const saved = saveToRunnerScript(tempMeta.id, input.script || '')
    if (!saved) return { ok: false, error: '脚本写入失败' }
    r = new SourceRunner({ ...tempMeta, bytes: saved })
    tempRunners.set(tempMeta.id, r)
  }

  const bootErr = await r.ensureBoot()
  if (bootErr) {
    if (tempMeta) cleanupTemp(tempMeta.id)
    return { ok: false, error: '脚本启动失败: ' + bootErr }
  }
  // 等待 inited（脚本主动回报能力；有中央服务器依赖的脚本可能更久，测活给宽限）
  await waitInited(r, 8000)
  const info = { type, musicInfo: buildMusicInfo(source, pid, {}) }
  const res = await r.invoke(source, 'musicUrl', info)
  const caps = r.capabilities
  if (tempMeta) cleanupTemp(tempMeta.id)
  if (res.ok) return { ok: true, url: res.data, ms: res.ms, capabilities: caps }
  return { ok: false, error: res.error || '调用失败', ms: res.ms, capabilities: caps }
}

function waitInited(r: SourceRunner, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t0 = Date.now()
    const iv = setInterval(() => {
      if (r.capabilities && Object.keys(r.capabilities).length) { clearInterval(iv); resolve(); return }
      if (Date.now() - t0 > ms) { clearInterval(iv); resolve(); return }
    }, 200)
  })
}

// 临时测试 runner 的脚本落盘（不入 meta.json）
const tempRunners = new Map<string, SourceRunner>()
function saveToRunnerScript(id: string, script: string): number | null {
  try {
    const tmp = scriptFile(id)
    const t = tmp + '.tmp'
    fs.writeFileSync(t, script, { mode: 0o600 })
    fs.renameSync(t, tmp)
    return Buffer.byteLength(script)
  } catch { return null }
}
function cleanupTemp(id: string): void {
  try { fs.unlinkSync(scriptFile(id)) } catch { /* ignore */ }
  const r = tempRunners.get(id)
  if (r) { r.kill(); tempRunners.delete(id) }
}

function updateCapabilities(id: string, caps: Record<string, string[]>, lastAlert?: { log?: string; updateUrl?: string }): void {
  if (!metas) return
  const m = metas.find((x) => x.id === id)
  if (!m) return
  if (caps && Object.keys(caps).length) m.capabilities = caps
  if (lastAlert) m.lastAlert = lastAlert
  persistMeta()
}

// ============================== 解析链（供 online/代理使用） ==============================
const runners = new Map<string, SourceRunner>()
const getRunner = (id: string): SourceRunner => {
  let r = runners.get(id)
  if (!r) {
    const m = getUserSource(id)
    if (!m) return new SourceRunner({ id, name: id, enabled: false, capabilities: {}, bytes: 0, updatedAt: 0 })
    r = new SourceRunner(m)
    runners.set(id, r)
  }
  return r
}
const dropRunner = (id: string): void => {
  runners.delete(id)
}

/**
 * 第三方音源的 hash 口径与本站内置 id 不一致：本站酷我 id 形如 `MUSIC_xxx`，
 * 而洛雪生态的音源普遍按纯数字 rid 拼上游请求——带前缀会被上游判为非法参数，
 * 返回「请输入歌曲id」这类空响应。此处按平台归一，其余源保持原样。
 */
const normalizeSourceId = (source: string, id: string): string => {
  switch (source) {
    case 'kw': return id.replace(/^MUSIC_/i, '')
    default: return id
  }
}

export interface ResolveAttempt {
  url: string
  via: string
  ms: number
  complete?: boolean
  totalBytes?: number | null
}

/**
 * 依序产出启用的第三方源候选直链。
 * 这里只判断脚本是否返回了 http(s) 字符串；是否可播放由调用方探活后决定。
 * 候选产出与验收分离到同一迭代链，避免首个无效地址阻断后续已启用源。
 */
export async function* iterateUserSourceUrls(
  source: string,
  id: string,
  quality = '128k',
  extra?: Record<string, any>,
  deadline = Date.now() + 15_000,
): AsyncGenerator<ResolveAttempt, void, unknown> {
  ensureLoaded()
  if (!metas || !metas.length) return
  const enabled = metas.filter((m) => m.enabled)
  if (!enabled.length) return
  const s = String(source).substring(0, 16)
  const pid = String(id).substring(0, 128)
  // 最多试 4 个脚本，启动与执行共享调用方的绝对截止时间。
  let tried = 0
  for (const m of enabled) {
    if (tried >= 4) break
    const caps = m.capabilities
    if (caps && Object.keys(caps).length && !(caps[s] || []).includes('musicUrl')) continue
    const script = readScript(m.id)
    if (!script) continue
    const budget = deadline - Date.now()
    if (budget < 2000) break
    tried++
    const started = performance.now()
    try {
      const r = getRunner(m.id)
      const info = { type: quality, musicInfo: buildMusicInfo(s, pid, extra) }
      const res = await r.invoke(s, 'musicUrl', info, Math.min(INVOKE_TIMEOUT, budget), deadline)
      const ms = Math.round(performance.now() - started)
      if (res.ok && typeof res.data === 'string' && /^https?:\/\//i.test(res.data)) {
        yield { url: res.data, via: m.id, ms }
      } else {
        accessLog.info(`在线脚本无候选：source=${s} via=${m.id} ms=${ms}`)
      }
    } catch {
      accessLog.warn(`在线脚本异常：source=${s} via=${m.id} ms=${Math.round(performance.now() - started)}`)
    }
  }
}

/**
 * 脚本健康度熔断（根因：竞速对所有启用脚本一视同仁，长期失效端点每次都占满 5s 探活超时，
 * 拖慢整首解析与切歌）。仅统计「脚本给出了 http(s) URL 但真实探活失败」，启动失败/超时
 * 不计数，避免误伤慢但可用的脚本；连续 3 次失败熔断 15 分钟，到期自动半开重试。
 */
const CIRCUIT_FAIL_THRESHOLD = 3
const CIRCUIT_COOLDOWN_MS = 15 * 60 * 1000
const circuitState = new Map<string, { fails: number; until: number }>()

const circuitOpen = (id: string): boolean => {
  const s = circuitState.get(id)
  if (!s || !s.until) return false
  if (s.until > Date.now()) return true
  circuitState.delete(id) // 冷却结束 → 半开，重置计数给一次探测机会
  return false
}
const circuitFail = (id: string): void => {
  const s = circuitState.get(id) ?? { fails: 0, until: 0 }
  s.fails++
  if (s.fails >= CIRCUIT_FAIL_THRESHOLD) s.until = Date.now() + CIRCUIT_COOLDOWN_MS
  circuitState.set(id, s)
}
const circuitOk = (id: string): void => { circuitState.delete(id) }
export const userSourceCircuitState = (): Record<string, { fails: number; until: number }> =>
  Object.fromEntries(circuitState)
/** 测试隔离用：清空熔断状态 */
export const clearUserSourceCircuit = (): void => { circuitState.clear() }

/**
 * 并发竞速解析（用户拍板 2026-12-22）：对所有启用且支持该平台的脚本并发调用 musicUrl，
 * 每个脚本返回的直链都必须经真实探活确认可播，完整整曲优先胜出；只有试听片段时取最长者。
 *
 * 为什么不用 iterateUserSourceUrls（串行）：第三方脚本 qdy 内部用 `Promise.any` 抢跑，
 * 零延迟拼接的失效模板端点（175.27.166.236 / nxinxz）永远先于需真实请求的可用端点
 * （星海 gdstudio）返回。串行取第一个会被这个失效 URL 卡住，探活拒绝后虽会试下一个脚本，
 * 但同一脚本内的可用端点已被丢弃。并发竞速让每个脚本的结果都独立探活，绕开脚本内部抢跑缺陷。
 * 进一步按 Range 响应头总字节与标注时长判定整曲/片段，避免短试听抢先胜出导致播放时长不全。
 *
 * 返回 null 表示所有脚本都拿不到可播直链（交由内置源/报错）。
 */
export const raceUserSourceUrls = async (
  source: string,
  id: string,
  quality = '128k',
  extra?: Record<string, any>,
  deadline = Date.now() + 15_000,
  audioExt?: string,
  referer?: string,
  budgetMs?: number,
  expectedDurationMs = 0,
): Promise<ResolveAttempt | null> => {
  ensureLoaded()
  if (!metas || !metas.length) return null
  const s = String(source).substring(0, 16)
  const pid = String(id).substring(0, 128)
  const enabled = metas.filter((m) => m.enabled)
  if (!enabled.length) return null
  const candidates = enabled
    .filter((m) => {
      if (circuitOpen(m.id)) return false
      const caps = m.capabilities
      return !caps || !Object.keys(caps).length || !!(caps[s] || []).includes('musicUrl')
    })
    .slice(0, 6) // 对齐"选前 6 个源"的方案，避免并发过多脚本拖慢/过载
  if (!candidates.length) return null

  const info = buildMusicInfo(s, pid, extra)
  const collected: ResolveAttempt[] = []
  let winner: ResolveAttempt | null = null
  const stateOf = (c: ResolveAttempt): AudioCompleteState => c.complete === false ? 'incomplete' : 'unknown'
  const bestPreview = (): ResolveAttempt | null =>
    pickBestAudioCandidate(collected, (c) => c.totalBytes ?? null, stateOf)

  await new Promise<void>((resolve) => {
    let settled = false
    let pending = candidates.length
    const finish = (): void => {
      if (settled) return
      if (winner || pending === 0) {
        settled = true
        if (!winner) winner = bestPreview()
        resolve()
      }
    }
    // 片段提前收尾（第五十九轮）：已有片段候选 2.5s 仍无整曲即返回最长片段，
    // 不等挂死脚本拖满 deadline（实测洛雪 P90 11.5s 主因）。
    let previewTimer: ReturnType<typeof setTimeout> | null = null
    const armPreviewTimer = (): void => {
      if (previewTimer || settled) return
      previewTimer = setTimeout(() => {
        if (settled) return
        settled = true
        if (!winner) winner = bestPreview()
        resolve()
      }, 2500)
      previewTimer.unref?.()
    }
    // 兜底定时器：到 deadline 仍未定出胜者就结束，避免悬挂
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      if (!winner) winner = bestPreview()
      resolve()
    }, Math.max(0, deadline - Date.now()))
    timer.unref?.()

    for (const m of candidates) {
      void (async () => {
        try {
          const script = readScript(m.id)
          if (!script) return
          const r = getRunner(m.id)
          const bootErr = await r.ensureBoot()
          if (bootErr) return
          const started = performance.now()
          const budget = Math.max(0, deadline - Date.now())
          if (budget < 1000) return
          const res = await r.invoke(s, 'musicUrl', { type: quality, musicInfo: info }, Math.min(INVOKE_TIMEOUT, budget))
          const ms = Math.round(performance.now() - started)
          if (!res.ok || typeof res.data !== 'string' || !/^https?:\/\//i.test(res.data)) return
          // 真实探活：失效模板 URL 在这里被拒绝，并校验是否为试听/截断片段
          const remaining = Math.max(0, deadline - Date.now())
          const probe = await probePlayableUrlDetail(res.data as string, referer, remaining || budgetMs, audioExt, expectedDurationMs)
          if (!probe.ok) {
            circuitFail(m.id)
            accessLog.warn(`竞速候选不可用：source=${s} via=${m.id} ms=${ms}`)
            return
          }
          circuitOk(m.id)
          const attempt: ResolveAttempt = {
            url: res.data as string, via: m.id, ms,
            complete: probe.complete, totalBytes: probe.totalBytes,
          }
          collected.push(attempt)
          if (!probe.complete) armPreviewTimer()
          if (probe.complete && !settled) {
            winner = attempt
            settled = true
            resolve()
          }
        } catch {
          /* 单个脚本失败不影响其他并发候选 */
        } finally {
          pending--
          // 第五十九轮修：此前任一候选结束就 clearTimeout(deadline 定时器)，
          // 剩余脚本挂死时竞速只能等 invoke 超时；只在已定胜负时清。
          if (settled) { clearTimeout(timer); if (previewTimer) clearTimeout(previewTimer) }
          finish()
          if (settled) resolve()
        }
      })()
    }
  })

  return winner
}

/** 兼容旧调用：返回第一个由脚本给出的候选，不做可用性验收。 */
export const resolveFromUserSources = async (source: string, id: string, quality = '128k', extra?: Record<string, any>): Promise<ResolveAttempt | null> => {
  for await (const attempt of iterateUserSourceUrls(source, id, quality, extra)) return attempt
  return null
}

/**
 * 通用调用某个已启用第三方源的任意 action（如 musicSearch / musicUrl）。
 * 供 FM 建池（落雪源搜索）、源探活复用；返回 null 表示源不可用或未启用。
 * 与 resolveFromUserSources 共享同样的资源护栏（invoke 看门狗、boot 等待）。
 */
export const invokeUserSource = async (
  id: string,
  source: string,
  action: string,
  info: Record<string, any>,
  timeoutMs = INVOKE_TIMEOUT,
  opts?: { allowDisabled?: boolean },
): Promise<{ ok: boolean; data?: any; error?: string; ms?: number } | null> => {
  ensureLoaded()
  const m = metas!.find((x) => x.id === safeId(id))
  // 第四十轮根源修复：探活必须能调用未启用源，否则导入先禁用→探活恒 null
  // →分数恒 0→永不启用死锁（VM 实测 20 源全禁用、单轮 433ms 假成功）。
  if (!m || (!m.enabled && !opts?.allowDisabled)) return null
  if (!readScript(m.id)) return null
  const r = getRunner(m.id)
  const bootErr = await r.ensureBoot()
  if (bootErr) return { ok: false, error: bootErr }
  if (action === 'musicSearch' || action === 'musicUrl') await waitInited(r, 8000)
  return r.invoke(source, action, info, timeoutMs)
}

/** 构造脚本期望的 musicInfo：脚本普遍读 hash/songmid/songId；尽量多给已知字段 */
export function buildMusicInfo(source: string, id: string, extra?: Record<string, any>): Record<string, any> {
  const e = extra && typeof extra === 'object' ? extra : {}
  // 归一后再透出，避免脚本拿带前缀的 id 去请求上游
  id = normalizeSourceId(source, id)
  const hash = typeof e.hash === 'string' && e.hash ? String(e.hash) : id
  const songmid = typeof e.songmid === 'string' && e.songmid ? String(e.songmid) : id
  const albumId = typeof e.albumId === 'string' ? String(e.albumId) : undefined
  return {
    source,
    id,
    hash,
    songmid,
    songId: id,
    rid: id,
    albumId,
    name: typeof e.name === 'string' ? e.name : '',
    singer: typeof e.singer === 'string' ? e.singer : '',
    album: typeof e.album === 'string' ? e.album : '',
    interval: typeof e.interval === 'number' ? e.interval : 0,
    pic: typeof e.pic === 'string' ? e.pic : '',
    meta: { songId: id, albumName: typeof e.album === 'string' ? e.album : undefined, picUrl: typeof e.pic === 'string' ? e.pic : undefined },
  }
}

/** 应用退出清理 */
export const shutdownUserSources = (): void => {
  for (const r of runners.values()) r.kill()
  for (const r of tempRunners.values()) r.kill()
  runners.clear()
  tempRunners.clear()
}
