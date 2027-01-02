// ---------------------------------------------------------------------------
// 音乐源单一管线（第四十一轮统一，用户质疑三入口两套逻辑后审计定版）
//   三入口共用 runSourcePipeline，参数仅触发来源（+手动勾选时的选择范围）：
//     ① 后台自动更新：启动延迟首轮 + 每 4 小时定时（startAutoUpdate）
//     ② 一键更新：后台按钮 POST /auto-update/run
//     ③ 一键导入全部 / 勾选入库：POST /source-registries/apply
//   管线步骤恒定：refresh 清单 → 下载入库/升级（导入即启用）→ 存量禁用源
//   一并启用并 boot → 全源探活打分（只作报告，不删不禁）→ 状态落盘。
//   兜底：网络失败 / 清单为空时保留现有源，本轮跳过，绝不误删。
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
    /** 第四十一轮：本轮触发来源 auto/manual-update/manual-import */
    trigger?: string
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
      }, PROBE_TIMEOUT, { allowDisabled: true })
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
export type SourcePipelineTrigger = 'auto' | 'manual-update' | 'manual-import'
export interface SourcePipelineResult {
  imported: number
  upgraded: number
  removed: string[]
  kept: string[]
  trigger: SourcePipelineTrigger
  /** 本轮逐源入库结果（install/upgrade/skip/fail），供一键导入前端汇总 */
  results: Awaited<ReturnType<typeof applyRemoteSources>>
  /** 探活分数报告（只报告，不删不禁） */
  scores: { id: string; name: string; score: number }[]
  list: ReturnType<typeof listUserSources>
}

/**
 * 单一音源管线：三入口唯一实现。
 * selection 仅手动勾选入库时传（选择范围），其余入口取清单全部候选（上限 40，
 * 与 applyRemoteSources 的批量上限一致）；启用策略/探活/boot/持久化恒定。
 */
export const runSourcePipeline = async (
  trigger: SourcePipelineTrigger,
  selection?: string[],
): Promise<{ ok: boolean; error?: string; result?: SourcePipelineResult }> => {
  if (running) return { ok: false, error: '音源管线正在运行，请稍后再试' }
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

    // ② 下载/升级候选源：导入即启用（第四十轮定版，先禁用测评选前 6 的旧
    //    流程因探活拒绝未启用源而死锁）。一次调用处理全部候选，去重/跳过
    //    由 applyRemoteSources 统一判定，三入口无差异。
    const wanted = (selection && selection.length
      ? selection
      : remote.list.map((s) => s.key)).slice(0, 40)
    const results = await applyRemoteSources(wanted, { enable: true, refresh: false })
    // 存量已装但被禁用的（死锁遗留/手动关过）一并启用并 boot 填 capabilities
    await mapLimit(listUserSources().filter((m) => !m.enabled), PROBE_CONCURRENCY,
      async (m) => { await setUserSourceEnabled(m.id, true).catch(() => null) })

    // ③ 测评所有已装源：真实探活打分（会员曲权重高），分数只作报告，不删不禁。
    const all = listUserSources()
    const scored = await mapLimit(all, PROBE_CONCURRENCY, async (m) => ({
      id: m.id, score: await probeSource(m.id, m.capabilities), name: m.name,
    }))
    scored.sort((a, b) => b.score - a.score)

    const result: SourcePipelineResult = {
      imported: results.filter((a) => a.action === 'install').length,
      upgraded: results.filter((a) => a.action === 'upgrade').length,
      removed: [],
      kept: scored.filter((x) => x.score > 0).map((x) => x.id),
      trigger,
      results,
      scores: scored,
      list: listUserSources(),
    }
    state.lastResult = {
      imported: result.imported, upgraded: result.upgraded,
      removed: result.removed, kept: result.kept, trigger,
    }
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
    const r = await runSourcePipeline('auto')
    // 管线被手动触发占用时 60s 后重试，不吞掉本轮自动更新
    if (!r.ok && running) { const t = setTimeout(() => { void tick() }, 60_000); t.unref?.() }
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
