// ---------------------------------------------------------------------------
// 直链探活（第三方 JS 音源的兜底校验）
//
// 为什么需要：第三方脚本"解析成功"只代表它返回了一个 http(s) 字符串，不代表这个地址活着。
// 2026-09 实测 qdy 脚本的咪咕通道（music.haitangw.cc/musicapi/mg.php）整站返回 404 HTML：
// 解析链认为成功 → 不回退内置适配器 → 浏览器拿到 404 → <audio> error →
// 播放器按错误级联自动跳歌（用户看到的就是"点了没反应/一直跳"）。
// 所以采纳第三方直链前先探一次活：只等响应头，拿到就取消响应体，不下载内容。
//
// 成本控制：同一域名连续失败会进 5 分钟黑名单，避免每首歌都白等一次探活。
// 误判的代价只是"这一次走内置适配器"，比播不出来小得多。
// ---------------------------------------------------------------------------
import { accessLog } from '@/utils/log4js'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const PROBE_TIMEOUT = 5000
const DEAD_HOST_TTL = 5 * 60 * 1000
const AUDIO_EXTENSION_RE = /\.(?:mp3|m4a|aac|flac|wav|ogg|oga|opus|webm|mp4)$/i
const GENERIC_BINARY_TYPES = new Set(['application/octet-stream', 'binary/octet-stream'])

/** hostname → 判死时间戳（黑名单内直接判不可用，不再探） */
const deadHosts = new Map<string, number>()

const responseFileName = (res: Response, u: URL): string => {
  const disposition = res.headers.get('content-disposition') || ''
  const encoded = /filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(disposition)?.[1]
  if (encoded) {
    const raw = encoded.trim().replace(/^"|"$/g, '')
    try { return decodeURIComponent(raw) } catch { return raw }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(disposition)?.[1]
  return plain || u.pathname
}

/**
 * 正向判定：2xx 之外，还必须有可识别的媒体证据。
 * 优先信任明确的 audio/*；无 MIME 或通用二进制时，只接受 URL/Content-Disposition
 * 中明确的音频扩展名。JSON、HTML、纯文本等错误响应一律拒绝。
 */
const isPlayableResponse = (res: Response, u: URL): boolean => {
  if (res.status !== 200 && res.status !== 206) return false
  const ct = String(res.headers.get('content-type') ?? '').toLowerCase().split(';')[0].trim()
  if (ct.startsWith('audio/')) return true
  const name = responseFileName(res, u)
  if ((ct === 'video/mp4' || ct === 'application/mp4') && AUDIO_EXTENSION_RE.test(name)) return true
  if ((!ct || GENERIC_BINARY_TYPES.has(ct)) && AUDIO_EXTENSION_RE.test(name)) return true
  return false
}

/**
 * 探活：能取到落地且具备音频证据的响应才视为可用。
 * 只排除 HTML 会把 JSON 错误页等响应误判为音频，导致播放器拿到错误内容。
 */
export const probePlayableUrl = async (rawUrl: string, referer?: string): Promise<boolean> => {
  let u: URL
  try { u = new URL(rawUrl) } catch { return false }
  if (u.protocol != 'http:' && u.protocol != 'https:') return false

  const deadAt = deadHosts.get(u.hostname)
  if (deadAt && Date.now() - deadAt < DEAD_HOST_TTL) return false

  try {
    const headers: Record<string, string> = { 'User-Agent': UA, Accept: '*/*' }
    if (referer) headers.Referer = referer
    const res = await fetch(u, { method: 'GET', headers, redirect: 'follow', signal: AbortSignal.timeout(PROBE_TIMEOUT) })
    const ct = String(res.headers.get('content-type') ?? '').toLowerCase()
    // 只关心响应头：立刻取消，避免把整首歌拉下来
    try { await res.body?.cancel() } catch { /* ignore */ }
    const ok = isPlayableResponse(res, u)
    if (!ok) {
      deadHosts.set(u.hostname, Date.now())
      accessLog.warn(`直链探活失败（${res.status} ${ct || 'no-ct'}）：${u.hostname}${u.pathname.substring(0, 60)}`)
    }
    return ok
  } catch (e) {
    deadHosts.set(u.hostname, Date.now())
    accessLog.warn(`直链探活异常：${u.hostname}${u.pathname.substring(0, 60)} ${(e as Error).message}`)
    return false
  }
}

/** 某个域名是否在探活黑名单里（管理后台展示"第三方源疑似失效"用） */
export const isHostDead = (hostname: string): boolean => {
  const t = deadHosts.get(hostname)
  return !!t && Date.now() - t < DEAD_HOST_TTL
}
