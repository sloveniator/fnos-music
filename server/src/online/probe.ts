// ---------------------------------------------------------------------------
// 直链探活（第三方 JS 音源的兜底校验）
//
// 为什么需要：第三方脚本"解析成功"只代表它返回了一个 http(s) 字符串，不代表这个地址活着。
// 2026-09 实测 qdy 脚本的咪咕通道（music.haitangw.cc/musicapi/mg.php）整站返回 404 HTML：
// 解析链认为成功 → 不回退内置适配器 → 浏览器拿到 404 → <audio> error →
// 播放器按错误级联自动跳歌（用户看到的就是"点了没反应/一直跳"）。
// 所以采纳第三方直链前先探一次活：只等响应头，拿到就取消响应体，不下载内容。
//
// 单首歌曲失败不能代表整个 CDN 不可用；只淘汰当前候选。
// ---------------------------------------------------------------------------
import { accessLog } from '@/utils/log4js'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const PROBE_TIMEOUT = 5000
const AUDIO_EXTENSION_RE = /\.(?:mp3|m4a|aac|flac|wav|ogg|oga|opus|webm|mp4)$/i
const GENERIC_BINARY_TYPES = new Set(['application/octet-stream', 'binary/octet-stream'])
/** 与 Android AudioCompleteness 同尺度：保守 48kbps 音乐下界 + 容器头容差。 */
const MIN_BYTES_PER_SEC = 6000
const TOLERANCE_BYTES = 4096

export type AudioCompleteState = 'complete' | 'unknown' | 'incomplete'
export interface ProbeAudioResult {
  ok: boolean
  status: number
  totalBytes: number | null
  state: AudioCompleteState
  complete: boolean
}

/** 206 必须读 Content-Range 的 /total（Content-Length 只是本段长度）；200 才能读 Content-Length。 */
export const parseTotalBytes = (status: number, contentRange: string | null, contentLength: string | null): number | null => {
  if (status === 206) {
    const tail = String(contentRange ?? '').split('/').pop()?.trim()
    if (!tail || tail === '*') return null
    const n = Number(tail)
    return Number.isFinite(n) && n > 0 ? n : null
  }
  if (status === 200) {
    const n = Number(String(contentLength ?? '').trim())
    return Number.isFinite(n) && n > 0 ? n : null
  }
  return null
}

export const audioCompletenessState = (totalBytes: number | null, expectedDurationMs: number): AudioCompleteState => {
  if (totalBytes == null || expectedDurationMs <= 0) return 'unknown'
  const minBytes = Math.floor(expectedDurationMs / 1000) * MIN_BYTES_PER_SEC + TOLERANCE_BYTES
  return totalBytes >= minBytes ? 'complete' : 'incomplete'
}

/** 候选优选：完整 > 长度未知 > 片段；同档按总字节降序，片段兜底取最长者。 */
export const pickBestAudioCandidate = <T>(
  candidates: T[],
  totalBytesOf: (item: T) => number | null,
  stateOf: (item: T) => AudioCompleteState,
): T | null => {
  const rank = (s: AudioCompleteState): number => s === 'complete' ? 2 : s === 'unknown' ? 1 : 0
  return candidates.reduce<T | null>((best, cur) => {
    if (!best) return cur
    const dr = rank(stateOf(cur)) - rank(stateOf(best))
    if (dr !== 0) return dr > 0 ? cur : best
    return (totalBytesOf(cur) ?? 0) > (totalBytesOf(best) ?? 0) ? cur : best
  }, null)
}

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
const isPlayableResponse = (res: Response, u: URL, audioExt?: string): boolean => {
  if (res.status !== 200 && res.status !== 206) return false
  const ct = String(res.headers.get('content-type') ?? '').toLowerCase().split(';')[0].trim()
  if (ct.startsWith('audio/')) return true
  const name = responseFileName(res, u)
  // MP4 容器既可是视频也可是纯音频：汽水音频流用 m4a 容器，上游却标 video/mp4 且路径无扩展名。
  // 当调用方按源声明 audioExt='m4a' 时，video/mp4|application/mp4 视为可播（与中转层
  // web/api.ts 对汽水强制 audio/mp4 的修正对齐）；未声明的源仍必须靠文件名扩展名证明，
  // 避免把真正的视频 URL 误判为音频。
  if (ct === 'video/mp4' || ct === 'application/mp4') {
    if (audioExt === 'm4a' || AUDIO_EXTENSION_RE.test(name)) return true
    return false
  }
  if ((!ct || GENERIC_BINARY_TYPES.has(ct)) && AUDIO_EXTENSION_RE.test(name)) return true
  return false
}

/**
 * 探活：能取到落地且具备音频证据的响应才视为可用，并从 Range 响应头提取总字节判定整曲/片段。
 * 只排除 HTML 会把 JSON 错误页等响应误判为音频，导致播放器拿到错误内容。
 */
export const probePlayableUrlDetail = async (
  rawUrl: string,
  referer?: string,
  budgetMs = PROBE_TIMEOUT,
  audioExt?: string,
  expectedDurationMs = 0,
): Promise<ProbeAudioResult> => {
  const timeoutMs = Math.min(PROBE_TIMEOUT, budgetMs)
  const fail: ProbeAudioResult = { ok: false, status: 0, totalBytes: null, state: 'incomplete', complete: false }
  if (timeoutMs <= 0) return fail
  let u: URL
  try { u = new URL(rawUrl) } catch { return fail }
  if (u.protocol != 'http:' && u.protocol != 'https:') return fail

  const started = performance.now()
  try {
    const headers: Record<string, string> = { 'User-Agent': UA, Accept: '*/*', Range: 'bytes=0-1023' }
    if (referer) headers.Referer = referer
    const res = await fetch(u, { method: 'GET', headers, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) })
    const ct = String(res.headers.get('content-type') ?? '').toLowerCase().slice(0, 80)
    // 只关心响应头，不让取消响应体的等待占用解析时间。
    void res.body?.cancel().catch(() => {})
    const ok = isPlayableResponse(res, res.url ? new URL(res.url) : u, audioExt)
    if (!ok) {
      accessLog.warn(`直链探活失败：host=${u.hostname} status=${res.status} type=${ct || 'no-ct'} ms=${Math.round(performance.now() - started)}`)
      return { ...fail, status: res.status }
    }
    const totalBytes = parseTotalBytes(res.status, res.headers.get('content-range'), res.headers.get('content-length'))
    const state = audioCompletenessState(totalBytes, expectedDurationMs)
    return { ok: true, status: res.status, totalBytes, state, complete: state !== 'incomplete' }
  } catch (e) {
    accessLog.warn(`直链探活异常：host=${u.hostname} error=${(e as Error).name} ms=${Math.round(performance.now() - started)}`)
    return fail
  }
}

/** 兼容旧调用：只关心是否可播。 */
export const probePlayableUrl = async (
  rawUrl: string, referer?: string, budgetMs = PROBE_TIMEOUT, audioExt?: string,
): Promise<boolean> => (await probePlayableUrlDetail(rawUrl, referer, budgetMs, audioExt)).ok
