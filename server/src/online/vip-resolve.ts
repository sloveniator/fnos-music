// ---------------------------------------------------------------------------
// 会员曲兜底解析（服务端内置第三方公开聚合 API）
//
// 为什么需要：内置源 wy/kw 明确不做 VIP 解锁（wy.ts:9,282 / kw.ts:6,127）；
// 第三方脚本 qdy 内部用 Promise.any 抢跑——零延迟拼接的失效模板端点
// （175.27.166.236 / nxinxz）永远先于需真实请求的可用端点（星海 gdstudio）返回，
// 脚本只暴露抢跑后的那一个失效 URL，服务端"多脚本竞速"也拿不到被丢弃的可用端点。
// 因此根治必须在服务端直接调用可用的聚合 API，绕过脚本内部选择逻辑。
//
// 【渠道配置表（2026-12-22 重构）】
// 解析能力从"硬编码仅网易云"改为按渠道配置表驱动，为酷狗/酷我等渠道预留同等
// 配置槽位。每个渠道独立配置：端点 URL、source 映射、音质→码率映射、启用开关。
//   - wy：已实测可用（gdstudio），enabled=true，保持原有行为完全不变。
//   - kg/kw/tx/mg：预留槽位，enabled=false、endpoint 空——不实际启用。
//     原因：实测 gdstudio 只支持 netease（其它平台报 source not supported）；
//     其它公开端点要么失效、要么需鉴权/付费，无可用免鉴权端点。等用户导入源
//     或后续拿到可用端点，只需在此填 endpoint + enabled=true 即可接入，无需改调用方。
// 设计护栏：未配置/关闭的渠道返回 null，不影响内置源/第三方脚本/报错语义；
// 所有返回直链由调用方（onlineResolvePlayUrl）经 probePlayableUrl 真实探活后才采纳。
//
// 【快速失败改造（2026-12-23，第十二阶段卡顿根治）】
// 原实现单一端点 + 12s 同步长超时：上游 gdstudio 劣化（实测 521/20s 超时）时，
// 每次 VIP 曲都白等 12s，与前端重试叠加堵死在线音乐/FM/歌单队列。本版改为：
//   1) 分层短超时：主路（解锁端点）3s、降级路（裸接口）2s，总预算硬上限 5s；
//   2) 主路失败/超时/非 200/无 url → 立即降级备选端点，两路都失败才返回 null；
//   3) 未启用渠道仍直接返回 null，行为不变。
// 这是修复"单点依赖 + 长超时"的架构缺陷，不是绕过限制/临时兼容的补丁。
// ---------------------------------------------------------------------------
import { accessLog } from '@/utils/log4js'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

/** 分层超时：主路 3s + 降级 2s，总预算硬上限 5s（原 12s 单点超时） */
const PRIMARY_TIMEOUT = 3_000
const FALLBACK_TIMEOUT = 2_000
const VIP_BUDGET_CAP = 5_000

/** 渠道→码率的默认映射（各平台音质档位与码率语义不同，故集中声明） */
const DEFAULT_QUALITY_BR: Record<string, string> = {
  '128k': '128', '192k': '192', '320k': '320', flac: '740', flac24bit: '999', '24bit': '999',
}

/**
 * 单个渠道的兜底解析配置。
 *  - endpoint：完整 URL 前缀（含固定查询参数），末尾由本模块拼 types=url&source=&id=&br=
 *  - fallbackEndpoint：主路失败时的备选端点（同格式拼参）；缺省则不降级
 *  - sourceParam：传给上游的 source 值（可能与本项目渠道 id 不同，如 wy→netease）
 *  - qualityToBr：音质→码率映射；缺省用 DEFAULT_QUALITY_BR
 *  - enabled：关闭时该渠道不参与兜底，直接返回 null（预留槽位默认关闭）
 */
export interface VipChannelConfig {
  endpoint: string
  fallbackEndpoint?: string
  sourceParam: string
  qualityToBr: Record<string, string>
  enabled: boolean
  /** 备注：该端点当前可用性 / 待办说明，便于后续维护 */
  note?: string
}

/** 网易云 gdstudio 主端点（带 xbridge3 解锁参数）与降级端点（裸接口，去掉解锁参数） */
const GDSTUDIO_ENDPOINT =
  'https://music-api.gdstudio.xyz/api.php?use_xbridge3=true&loader_name=forest&need_sec_link=1&sec_link_scene=im&theme=light'
const GDSTUDIO_BARE_ENDPOINT = 'https://music-api.gdstudio.xyz/api.php'

/**
 * 渠道配置表。键为本项目渠道 id；只有 enabled=true 且 endpoint 非空才会真正发请求。
 * 酷狗/酷我/QQ/咪咕为预留槽位——接入时填入可用端点并打开 enabled 即可，调用方无需改动。
 */
export const VIP_CHANNELS: Record<string, VipChannelConfig> = {
  wy: {
    endpoint: GDSTUDIO_ENDPOINT,
    fallbackEndpoint: GDSTUDIO_BARE_ENDPOINT,
    sourceParam: 'netease',
    qualityToBr: DEFAULT_QUALITY_BR,
    enabled: true,
    note: 'gdstudio 主路由 xbridge3 解锁；降级路为裸接口（实测对部分 VIP 曲可秒回直链）。2026-12-23 上游整体 521，两路均短超时快速失败。',
  },
  kg: {
    endpoint: '',
    sourceParam: 'kugou',
    qualityToBr: DEFAULT_QUALITY_BR,
    enabled: false,
    note: '预留槽位：gdstudio 不支持 kugou；公开直链端点失效/需签名。待导入源或拿到可用端点后填 endpoint + enabled=true。',
  },
  kw: {
    endpoint: '',
    sourceParam: 'kuwo',
    qualityToBr: DEFAULT_QUALITY_BR,
    enabled: false,
    note: '预留槽位：gdstudio 不支持 kuwo；内置 kw 源不做 VIP。待可用端点。',
  },
  tx: {
    endpoint: '',
    sourceParam: 'tencent',
    qualityToBr: DEFAULT_QUALITY_BR,
    enabled: false,
    note: '预留槽位：gdstudio 不支持 tencent。待可用端点。',
  },
  mg: {
    endpoint: '',
    sourceParam: 'migu',
    qualityToBr: DEFAULT_QUALITY_BR,
    enabled: false,
    note: '预留槽位：gdstudio 不支持 migu。待可用端点。',
  },
}

/**
 * 对单个端点发起解析请求，返回候选直链或 null（超时/非 200/无 url 都视为失败）。
 * 不在此处探活——调用方 onlineResolvePlayUrl 会统一 probePlayableUrl 后才采纳。
 */
const fetchCandidate = async (
  endpoint: string,
  cfg: VipChannelConfig,
  rid: string,
  br: string,
  timeoutMs: number,
  via: 'primary' | 'fallback',
  source: string,
  started: number,
): Promise<string | null> => {
  if (!endpoint) return null
  const url = `${endpoint}&types=url&source=${encodeURIComponent(cfg.sourceParam)}&id=${encodeURIComponent(rid)}&br=${br}`
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
    })
    if (!res.ok) {
      accessLog.warn(`会员曲兜底解析失败：source=${source} rid=${rid} via=${via} HTTP=${res.status} ms=${Math.round(performance.now() - started)}`)
      return null
    }
    const body: any = await res.json()
    if (typeof body?.url !== 'string' || !/^https?:\/\//i.test(body.url)) {
      accessLog.warn(`会员曲兜底解析失败：source=${source} rid=${rid} via=${via} no-url ms=${Math.round(performance.now() - started)}`)
      return null
    }
    accessLog.info(`会员曲兜底解析：source=${source} rid=${rid} br=${br} via=${via} ms=${Math.round(performance.now() - started)}`)
    return body.url
  } catch (e) {
    accessLog.warn(`会员曲兜底解析失败：source=${source} rid=${rid} via=${via} ${(e as Error).name} ms=${Math.round(performance.now() - started)}`)
    return null
  }
}

/**
 * 用聚合 API 解析指定渠道的歌曲直链（含 VIP 曲）。
 * 主路失败/超时后立即降级备选端点；两路都失败返回 null（由调用方探活后再决定是否采纳）。
 * 总耗时受 budgetMs 与 VIP_BUDGET_CAP 双重约束，最长 5s，不再拖满 12s。
 * @returns 可播候选直链；渠道未配置/关闭/两路失败时返回 null
 */
export const resolveVipPlayUrl = async (
  source: string,
  id: string,
  quality = '128k',
  budgetMs = VIP_BUDGET_CAP,
): Promise<string | null> => {
  const cfg = VIP_CHANNELS[source]
  // 未配置、未启用、无端点的渠道直接跳过（酷狗/酷我等预留槽位当前走此分支）。
  if (!cfg || !cfg.enabled || !cfg.endpoint) return null
  const rid = String(id || '').replace(/\D/g, '')
  if (!rid) return null
  const brMap = cfg.qualityToBr || DEFAULT_QUALITY_BR
  const br = brMap[String(quality || '128k').toLowerCase()] || '128'
  const started = performance.now()
  const total = Math.min(VIP_BUDGET_CAP, Math.max(1, budgetMs))
  const deadline = Date.now() + total

  // 主路：解锁端点，短超时（受剩余预算约束）
  const primary = await fetchCandidate(cfg.endpoint, cfg, rid, br, Math.min(PRIMARY_TIMEOUT, total), 'primary', source, started)
  if (primary) return primary

  // 降级路：备选端点（裸接口），用主路剩余预算，且不超过降级超时
  const remaining = deadline - Date.now()
  if (cfg.fallbackEndpoint && remaining > 0) {
    const fallback = await fetchCandidate(cfg.fallbackEndpoint, cfg, rid, br, Math.min(FALLBACK_TIMEOUT, remaining), 'fallback', source, started)
    if (fallback) return fallback
  }
  return null
}
