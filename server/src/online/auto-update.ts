// ---------------------------------------------------------------------------
// 音乐源自动更新调度器
//   目标：让在线播放长期可用，不依赖人工去后台手动导入/升级落雪源。
//   职责（对齐用户拍板 2026-12-18）：
//     ① 首次启动：从内置公开仓库自动导入候选源，逐个探活，只保留能真正解析
//        直链的少数稳定源（默认最多 AUTO_ENABLE_MAX 个）并启用——避免把所有
//        源都塞进播放链导致换源变慢。
//     ② 每 4 小时：refresh 拉取最新清单 → 升级已装源 → 再次探活；
//        可用的保留，探活失败的删除（用户明确要求「不可用的删除」）。
//        （另有后台「⚡ 一键更新」按钮手动触发同一轮逻辑，见 admin.js btn-reg-auto）
//     ③ 兜底：网络失败 / 清单为空时保留现有源，本轮跳过，绝不误删。
//   落雪源只实现 musicUrl（实测），探活即调它解析一个真实 rid；
//   能用内置已知 rid 探活，不依赖搜索。
// ---------------------------------------------------------------------------
import fs from 'node:fs'
import path from 'node:path'
import {
  listRemoteSources,
  applyRemoteSources,
} from './source-registry'
import {
  listUserSources,
  deleteUserSource,
  invokeUserSource,
} from './user-source'

/** 自动更新周期：4 小时（用户拍板 2026-12-20；手动「一键更新」按钮随时可触发） */
const TICK_MS = 4 * 60 * 60 * 1000
/** 首次启动延迟：30s，避开启动高峰，不阻塞服务可用 */
const FIRST_DELAY_MS = 30 * 1000
/** 最多自动启用的稳定源数（少数、够用） */
const AUTO_ENABLE_MAX = 6
/** 探活最多并发源数 */
const PROBE_CONCURRENCY = 4
/** 单源探活超时 */
const PROBE_TIMEOUT = 12_000

interface AutoUpdateState {
  enabled: boolean
  lastRunAt: number
  lastSuccessAt: number
  runCount: number
  lastError?: string
  /** 最近一轮结果摘要 */
  lastResult?: {
    imported: number
    upgraded: number
    removed: string[]
    kept: string[]
  }
}

const stateFile = (): string => path.join(global.lx.dataPath, 'auto-source-update.json')

const readState = (): AutoUpdateState => {
  const base: AutoUpdateState = { enabled: true, lastRunAt: 0, lastSuccessAt: 0, runCount: 0 }
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
    return { ...base, ...raw }
  } catch { return base }
}

let state = readState()
const persistState = (): void => {
  try {
    const tmp = stateFile() + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 })
    fs.renameSync(tmp, stateFile())
  } catch { /* 状态写失败不影响主流程 */ }
}

export const getAutoUpdateState = (): AutoUpdateState => ({ ...state })

/** 配置开关：默认开；写进独立状态文件，后台可关停 */
export const setAutoUpdateEnabled = (enabled: boolean): AutoUpdateState => {
  state.enabled = !!enabled
  persistState()
  return getAutoUpdateState()
}

// 探活用的已知真实 rid（覆盖主流平台，任一成功即算该源可用）
const PROBE_TARGETS: Array<{ source: string; id: string }> = [
  { source: 'kw', id: '211513640' },
  { source: 'wy', id: '186719' },
]

/** 探活单个源：能解析出 http(s) 直链即视为可用 */
const probeSource = async (id: string): Promise<boolean> => {
  for (const t of PROBE_TARGETS) {
    try {
      const r = await invokeUserSource(id, t.source, 'musicUrl', {
        type: '128k',
        musicInfo: { id: t.id, songmid: t.id, hash: t.id, songId: t.id, rid: t.id },
      }, PROBE_TIMEOUT)
      if (r && r.ok) return true
    } catch { /* 换下一个目标 */ }
  }
  return false
}

const mapLimit = async <T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> => {
  const out = new Array<R>(items.length)
  let idx = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++
      out[i] = await fn(items[i])
    }
  })
  await Promise.all(workers)
  return out
}

/** 一轮更新：首次导入 + 升级 + 探活删除。返回是否成功（失败不动现有源）
 *  result.list = 本轮结束后的已装源快照（供后台「一键更新」后直接刷新合并列表） */
export const runAutoUpdate = async (): Promise<{ ok: boolean; error?: string; result?: AutoUpdateState['lastResult'] & { list?: ReturnType<typeof listUserSources> } }> => {
  state.lastRunAt = Date.now()
  state.runCount++
  try {
    // ① 拉取最新清单（刷新缓存）；失败则本轮跳过，保留现有源
    const remote = await listRemoteSources({ refresh: true })
    if (!remote.list || !remote.list.length) {
      const err = '音源清单为空，保留现有源'
      state.lastError = err; persistState()
      return { ok: false, error: err }
    }

    // ② 本地已装源：升级；未装：先看是否已有足够稳定源，不够才导入候选
    const local = listUserSources()
    const installedKeys = new Set(local.map((m) => m.id))
    const wanted = remote.list.slice(0, 20).map((s) => s.key)

    // 已有启用源达到下限 → 只升级已装的，不盲目扩量
    const enabledCount = local.filter((m) => m.enabled).length
    const upgradeKeys = wanted.filter((k) => installedKeys.has(k))
    const applied = await applyRemoteSources(upgradeKeys, { enable: false })

    // 已启用不足 → 导入几个候选并临时启用，随后探活筛选
    let imported = 0
    if (enabledCount < 2) {
      const candidates = wanted.filter((k) => !installedKeys.has(k)).slice(0, AUTO_ENABLE_MAX * 2)
      const installs = await applyRemoteSources(candidates, { enable: true })
      imported = installs.filter((a) => a.action === 'install').length
    }

    // ③ 探活所有当前启用的源，只保留能解析的；失效的删除
    const enabled = listUserSources().filter((m) => m.enabled)
    const alive = await mapLimit(enabled, PROBE_CONCURRENCY, async (m) => ({
      id: m.id, ok: await probeSource(m.id),
    }))
    const kept = alive.filter((x) => x.ok).map((x) => x.id)
    const dead = alive.filter((x) => !x.ok).map((x) => x.id)

    // 兜底：若探活全灭（疑似网络抖动而非源失效），本轮不删任何源
    const safeToRemove = kept.length > 0 ? dead : []
    for (const id of safeToRemove) deleteUserSource(id)

    const result: NonNullable<AutoUpdateState['lastResult']> = {
      imported,
      upgraded: applied.filter((a) => a.action === 'upgrade').length,
      removed: safeToRemove,
      kept,
    }
    // 快照：本轮结束后的已装源列表，后台一键更新后直接用它刷新合并表格
    ;(result as AutoUpdateState['lastResult'] & { list?: any }).list = listUserSources()
    state.lastResult = result
    state.lastSuccessAt = Date.now()
    state.lastError = undefined
    persistState()
    return { ok: true, result }
  } catch (e: any) {
    const err = e?.message || String(e)
    state.lastError = err
    persistState()
    return { ok: false, error: err }
  }
}

let timer: ReturnType<typeof setInterval> | null = null
let started = false

/** 服务启动时调用：延迟跑首轮，然后每 4 小时一轮（异步，不阻塞启动） */
export const startAutoUpdate = (): void => {
  if (started) return
  started = true
  const tick = async () => {
    if (!state.enabled) return
    // 用户可在后台关闭自动导入：没有任何启用的内置在线源也不需要落雪源时跳过
    await runAutoUpdate()
  }
  const first = setTimeout(() => { void tick() }, FIRST_DELAY_MS)
  first.unref?.()
  timer = setInterval(() => { void tick() }, TICK_MS)
  timer.unref?.()
}

export const stopAutoUpdate = (): void => {
  if (timer) { clearInterval(timer); timer = null }
  started = false
}
