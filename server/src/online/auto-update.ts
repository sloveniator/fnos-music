// ---------------------------------------------------------------------------
// 音乐源自动更新调度器
//   目标：让在线播放长期可用，不依赖人工去后台手动导入/升级落雪源。
//   职责（对齐用户拍板 2026-12-18）：
//     ① 首次启动：从内置公开仓库自动导入候选源，逐个探活，只保留能真正解析
//        直链的少数稳定源（默认最多 AUTO_ENABLE_MAX 个）并启用——避免把所有
//        源都塞进播放链导致换源变慢。
//     ② 每 4 小时：refresh 拉取最新清单 → 升级已装源 → 真实测评各平台 → 按分数
//        选前 6 启用；0 分的删除（用户明确要求「不可用的删除」）。
//        （另有后台「⚡ 一键更新」按钮手动触发同一轮逻辑，见 admin.js btn-reg-auto）
//     ③ 兜底：网络失败 / 清单为空 / 测评全灭时保留现有源，本轮跳过，绝不误删。
//
// 【测评契约对齐播放侧（2026-12-23 修复）】
// 旧测评用伪造 musicInfo（把同一数字 id 塞进 id/songmid/hash/songId/rid，
// 元数据全空）且探活不传 referer/audioExt、只测 kw/wy 两平台，导致评分与真实
// 播放能力脱节（酷狗 hash 必须是 32 位 MD5、汽水 video/mp4 纯音频需 audioExt='m4a'）。
// 本版改为：
//   - 每个平台用本轮实测抓取的真实曲目元数据，经 buildMusicInfo 构造，与播放侧一致；
//   - 探活传 onlineStreamReferer / onlineAudioExt 对应值，与播放侧一致；
//   - 覆盖 kw/wy/kg/tx/mg/soda 六平台，并按脚本声明的 capabilities 只测支持的平台。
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
  setUserSourceEnabled,
  buildMusicInfo,
} from './user-source'
import { probePlayableUrl } from './probe'
import { SODA_REFERER, SODA_AUDIO_EXT } from './soda'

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
  /** 下一次定时触发时间（ms epoch）；enabled=false 时为 0 */
  nextRunAt?: number
  /** 最近一轮耗时（ms） */
  lastDurationMs?: number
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
let running = false
let nextTickAt = 0
const persistState = (): void => {
  try {
    const tmp = stateFile() + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 })
    fs.renameSync(tmp, stateFile())
  } catch { /* 状态写失败不影响主流程 */ }
}

/** 状态附带实时 running（不落盘，避免进程重启后残留 true） */
export const getAutoUpdateState = (): AutoUpdateState & { running: boolean } => ({ ...state, running })

/** 配置开关：默认开；写进独立状态文件，后台可关停 */
export const setAutoUpdateEnabled = (enabled: boolean): AutoUpdateState & { running: boolean } => {
  state.enabled = !!enabled
  state.nextRunAt = state.enabled ? (nextTickAt || Date.now() + FIRST_DELAY_MS) : 0
  persistState()
  return getAutoUpdateState()
}

/** 测评目标：各平台真实曲目（本轮实测抓取元数据），配权重；会员曲权重更高 */
interface ProbeTarget {
  source: string
  id: string
  weight: number
  /** 真实曲目元数据，供 buildMusicInfo 构造与播放侧一致的 musicInfo */
  extra: Record<string, any>
}

const PROBE_TARGETS: ProbeTarget[] = [
  {
    source: 'kw', id: '211513640', weight: 1,
    extra: { name: '晴天', singer: '周杰伦', album: '叶惠美', interval: 269000, pic: 'http://img3.sycdn.kuwo.cn/star/albumcover/240/s3s94/93/211513640.jpg' },
  },
  {
    source: 'wy', id: '186719', weight: 1,
    extra: { name: '无需要太多', singer: '张国荣', album: '钟情张国荣', interval: 268026, pic: 'https://p1.music.126.net/r3IYABY6Nc5yxMrCukWooA==/109951173322855172.jpg' },
  },
  {
    source: 'wy', id: '3379208273', weight: 3, // VIP 受限曲：内置源报"版权或 VIP 受限"，第三方可解才算强
    extra: { name: 'Prelude', singer: 'ONLY GAIN', album: 'Prelude', interval: 222068, pic: 'https://p1.music.126.net/KanEwX61kTsaEiLvOsQnJQ==/109951173317737831.jpg' },
  },
  {
    source: 'kg', id: 'b3a52a7a958bf0aed0ebfba2e9a818b7', weight: 1,
    extra: { hash: 'b3a52a7a958bf0aed0ebfba2e9a818b7', name: '晴天', singer: '周杰伦', album: '叶惠美', interval: 269000, pic: 'http://imge.kugou.com/stdmusic/240/20230920/20230920142503632013.jpg' },
  },
  {
    source: 'tx', id: '0039MnYb0qxYhV', weight: 1,
    extra: { songmid: '0039MnYb0qxYhV', songId: '97773', name: '晴天', singer: '周杰伦', album: '叶惠美', interval: 269000, meta: { songId: '97773', qq: { mid: '0039MnYb0qxYhV', songid: '97773' } } },
  },
  {
    source: 'mg', id: '3790007', weight: 1,
    extra: { name: '晴天', singer: '周杰伦', album: '叶惠美', interval: 270000, pic: 'https://d.musicapp.migu.cn/data/oss/resource/00/4t/9y/679feb591df148ddbc1e98110cd108de.webp' },
  },
  {
    source: 'soda', id: '7687832534810069034', weight: 1,
    extra: { name: '晴天（故事的小黄花热歌版）', singer: '初见雪', album: '晴天（故事的小黄花热歌版）', interval: 140616, pic: 'https://p3-luna.douyinpic.com/img/tos-cn-v-2774c002/o0FEqVBfImltCGsB8hoDfASZv6CFAAKgA9WqIi~tplv-b829550vbb-resize:300:300.jpg' },
  },
]

/** 与播放侧 index.ts:onlineStreamReferer / onlineAudioExt 严格对齐，避免测评误杀可播直链 */
const streamReferer = (source: string): string => source === 'soda' ? SODA_REFERER : 'http://www.kuwo.cn/'
const streamAudioExt = (source: string): string => source === 'soda' ? SODA_AUDIO_EXT : 'mp3'

/**
 * 给单个源打分：只测脚本声明支持的平台，用真实曲目 musicInfo 调 musicUrl，
 * 再经与播放侧一致的真实探活（含 referer/audioExt）确认可播才计分。
 * 分数 = 各目标权重之和，会员曲权重 3；capabilities 为空的老脚本测全部目标。
 *
 * 用户拍板方案（2026-12-22）：只认脚本返回字符串会把零延迟拼接的失效模板端点
 * （如 qdy 的 175.27.166.236、changqing 的 yinyue.haitangw.net）误判为可用，
 * 导致这些源入选前 6 却在播放时被拒 → 会员曲跳过。此处对齐播放侧的探活判定，
 * 并用分数排序确保"能解 VIP 的可播源"优先入选。
 */
const probeSource = async (
  id: string,
  capabilities?: Record<string, string[]>,
): Promise<number> => {
  let score = 0
  const caps = capabilities && Object.keys(capabilities).length ? capabilities : null
  for (const t of PROBE_TARGETS) {
    // 脚本明确不支持该平台时跳过，避免把"本来就不支持"算成"失效"
    if (caps && !(caps[t.source] || []).includes('musicUrl')) continue
    try {
      const r = await invokeUserSource(id, t.source, 'musicUrl', {
        type: '128k',
        musicInfo: buildMusicInfo(t.source, t.id, t.extra),
      }, PROBE_TIMEOUT)
      if (r && r.ok && typeof r.data === 'string' && /^https?:\/\//i.test(r.data)) {
        // 真实探活：与播放侧同参数，确认直链可落地且是音频，而非 404 HTML / 超时。
        if (await probePlayableUrl(r.data, streamReferer(t.source), PROBE_TIMEOUT, streamAudioExt(t.source))) {
          score += t.weight
        }
      }
    } catch { /* 换下一个目标 */ }
  }
  return score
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
  const startedTs = Date.now()
  state.lastRunAt = startedTs
  state.runCount++
  running = true
  try {
    // ① 拉取最新清单（刷新缓存）；失败则本轮跳过，保留现有源
    const remote = await listRemoteSources({ refresh: true })
    if (!remote.list || !remote.list.length) {
      const err = '音源清单为空，保留现有源'
      state.lastError = err; persistState()
      return { ok: false, error: err }
    }

    // ② 下载/升级最新清单里的候选源（用户拍板：先把十几到二十多种源全量更新下载）。
    const local = listUserSources()
    const installedKeys = new Set(local.map((m) => m.id))
    const wanted = remote.list.slice(0, 20).map((s) => s.key)

    // 已装的升级到最新版本；未装的导入（先不启用，统一在③测评后按分数选前 6）
    const upgradeKeys = wanted.filter((k) => installedKeys.has(k))
    const applied = await applyRemoteSources(upgradeKeys, { enable: false })
    const candidates = wanted.filter((k) => !installedKeys.has(k))
    const installs = await applyRemoteSources(candidates, { enable: false })
    const imported = installs.filter((a) => a.action === 'install').length

    // ③ 测评所有已装源：用真实探活打分（会员曲权重高），按分数排序选前 6 启用。
    //   - 分数 0（所有目标都拿不到可播直链）→ 删除（失效源）
    //   - 分数 > 0 但排名 6 名开外 → 保留但禁用（备用，不进播放链）
    const all = listUserSources()
    const scored = await mapLimit(all, PROBE_CONCURRENCY, async (m) => ({
      id: m.id, score: await probeSource(m.id, m.capabilities), name: m.name,
    }))
    scored.sort((a, b) => b.score - a.score)

    const alive = scored.filter((x) => x.score > 0)
    const dead = scored.filter((x) => x.score === 0)

    // 兜底：若测评全灭（疑似网络抖动而非源失效），本轮不删任何源、不改动启用状态
    if (alive.length > 0) {
      for (const id of dead.map((x) => x.id)) deleteUserSource(id)
      const winnerIds = new Set(alive.slice(0, AUTO_ENABLE_MAX).map((x) => x.id))
      // 先禁用所有落选/低分源，再启用前 6（setUserSourceEnabled 幂等）
      for (const m of all) {
        const shouldEnable = winnerIds.has(m.id)
        if (m.enabled !== shouldEnable) await setUserSourceEnabled(m.id, shouldEnable)
      }
    }

    const kept = alive.slice(0, AUTO_ENABLE_MAX).map((x) => x.id)
    const safeToRemove = alive.length > 0 ? dead.map((x) => x.id) : []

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
  } finally {
    state.lastDurationMs = Date.now() - startedTs
    running = false
    persistState()
  }
}

let timer: ReturnType<typeof setInterval> | null = null
let started = false

/** 服务启动时调用：延迟跑首轮，然后每 4 小时一轮（异步，不阻塞启动） */
export const startAutoUpdate = (): void => {
  if (started) return
  started = true
  // 先落盘下一次触发时间，后台打开即能核对调度周期
  nextTickAt = Date.now() + FIRST_DELAY_MS
  if (state.enabled) {
    state.nextRunAt = nextTickAt
    persistState()
  }
  const tick = async () => {
    if (!state.enabled) {
      state.nextRunAt = 0
      persistState()
      return
    }
    // setInterval 下一次触发恰在 TICK_MS 之后（tick 耗时远小于 4h）
    nextTickAt = Date.now() + TICK_MS
    state.nextRunAt = nextTickAt
    persistState()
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
