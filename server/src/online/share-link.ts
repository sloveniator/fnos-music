import type { OnlineCollection, OnlineItem } from './kw'

const SHORT = 'qishui.douyin.com'
const WEB = 'www.qishui.com'
const SHARE = 'music.douyin.com'
const ID = /^\d{1,24}$/
const MAX_BYTES = 4 * 1024 * 1024

type ShareKind = 'track' | 'playlist' | 'album'
export interface ShareTrack extends OnlineItem { officialUrl: string }
export interface SharePreview {
  source: 'soda'; type: ShareKind; officialUrl: string; metadataOnly: true
  info: OnlineCollection; list: ShareTrack[]; unavailable?: true
}

export const sodaTrackLink = (id: string): string => `https://${SHARE}/qishui/share/track?track_id=${id}`

const hostAllowed = (host: string) => [SHORT, WEB, 'qishui.com', SHARE].includes(host)
const safeUrl = (url: URL) => url.protocol === 'https:' && !url.username && !url.password && !url.port && hostAllowed(url.hostname)
const shortPath = /^\/s\/[A-Za-z0-9_-]{1,64}\/?$/

const landing = (url: URL) => {
  if (!safeUrl(url)) return null
  const m = url.hostname === SHARE ? /^\/qishui\/share\/(track|playlist|album)\/?$/.exec(url.pathname)
    : url.hostname === WEB || url.hostname === 'qishui.com' ? /^\/(?:share\/)?(track|playlist|album)(?:\/(\d{1,24}))?\/?$/.exec(url.pathname) : null
  if (!m) return null
  const type = m[1] as ShareKind
  const ids = url.searchParams.getAll(`${type}_id`)
  const id = m[2] ?? ids[0] ?? ''
  if (!ID.test(id) || ids.length > 1 || (m[2] && ids.length && ids[0] !== id)) return null
  const root = url.hostname === SHARE ? `https://${SHARE}/qishui/share` : `https://${WEB}/share`
  return { type, id, officialUrl: `${root}/${type}?${type}_id=${id}` }
}

export const findSodaShare = (text: string): URL | null => {
  for (const match of text.matchAll(/https?:\/\/[^\s<>"'，。！？、；）】]+/gi)) {
    let url: URL
    try { url = new URL(match[0].replace(/[),.;!?]+$/, '')) } catch { continue }
    if (!hostAllowed(url.hostname)) continue
    if (!safeUrl(url) || (!landing(url) && !(url.hostname === SHORT && shortPath.test(url.pathname)))) {
      throw new Error('不支持的汽水分享链接')
    }
    return url
  }
  return null
}

export const resolveSodaShare = async (input: URL, request = fetch, signal = AbortSignal.timeout(9000)) => {
  let url = input
  for (let step = 0; step <= 3; step++) {
    const result = landing(url)
    if (result) return result
    if (step === 3 || !safeUrl(url) || url.hostname !== SHORT || !shortPath.test(url.pathname)) break
    const queryless = `https://${SHORT}${url.pathname}`
    const response = await request(queryless, { redirect: 'manual', signal })
    const next = response.headers.get('location')
    await response.body?.cancel()
    if (![301, 302, 303, 307, 308].includes(response.status) || !next) break
    url = new URL(next, queryless)
  }
  throw new Error('汽水短链无法解析，请粘贴官方网页链接')
}

const readHtml = async (resp: Response) => {
  const type = resp.headers.get('content-type') ?? ''
  if (!resp.ok || !resp.body || !type.toLowerCase().startsWith('text/html') || Number(resp.headers.get('content-length')) > MAX_BYTES) {
    await resp.body?.cancel()
    throw new Error('汽水分享页面不可读')
  }
  const reader = resp.body.getReader()
  try {
    const decoder = new TextDecoder()
    let total = 0, html = ''
    while (true) {
      const { value, done } = await reader.read()
      if (done) return html + decoder.decode()
      total += value.byteLength
      if (total > MAX_BYTES) throw new Error('汽水分享页面过大')
      html += decoder.decode(value, { stream: true })
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
}

const extractLoader = (html: string) => {
  const match = /\b_ROUTER_DATA\s*=\s*(?=\{)/.exec(html)
  if (!match) return null
  const start = match.index + match[0].length
  let depth = 0, quoted = false, escaped = false
  for (let i = start; i < html.length; i++) {
    const c = html[i]
    if (quoted) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') quoted = false
    } else if (c === '"') quoted = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return JSON.parse(html.slice(start, i + 1))?.loaderData
  }
  return null
}

const text = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 200) : ''
const artists = (value: any) => Array.isArray(value) ? value.map(a => text(a?.name)).filter(Boolean).join('、').slice(0, 200) : ''
const item = (id: string, name: string, singer: string, album: string, ms: unknown): ShareTrack => ({
  source: 'soda', id, name, singer, album, intervalMs: typeof ms === 'number' && Number.isFinite(ms) ? Math.max(0, ms) : 0,
  pic: null, officialUrl: sodaTrackLink(id),
})

export const parseSodaSharePage = (html: string, ref: NonNullable<ReturnType<typeof landing>>): SharePreview => {
  const loader = extractLoader(html)
  const page = loader?.[`${ref.type}_page`]
  const info: OnlineCollection = { source: 'soda', id: ref.id, name: '', creator: '', trackCount: 0, pic: null }
  const preview: SharePreview = { source: 'soda', type: ref.type, officialUrl: ref.officialUrl, metadataOnly: true, info, list: [] }
  if (ref.type === 'track') {
    const audio = page?.audioWithLyricsOption
    if (page?.track_id !== ref.id || !text(audio?.trackName)) return { ...preview, unavailable: true }
    const t = audio.trackInfo
    info.name = text(audio.trackName); info.trackCount = 1
    preview.list.push(item(ref.id, info.name, text(audio.artistName) || artists(t?.artists), text(t?.album?.name), audio.duration))
    return preview
  }
  const collection = ref.type === 'playlist' ? page?.playlistInfo : page?.albumInfo
  const tracks = ref.type === 'playlist' ? page?.medias?.map?.((m: any) => m?.type === 'track' ? m?.entity?.track : null) : page?.trackList
  const name = text(collection?.title) || text(collection?.name) || text(collection?.public_title)
  if (collection?.id !== ref.id || !name || !Array.isArray(tracks)) return { ...preview, unavailable: true }
  info.name = name
  info.creator = text(collection?.owner?.public_name) || text(collection?.owner?.nickname) || artists(collection?.artists)
  for (const t of tracks.slice(0, 500)) {
    if (typeof t?.id !== 'string' || !ID.test(t.id) || !text(t.name)) continue
    preview.list.push(item(t.id, text(t.name), artists(t.artists), text(t.album?.name), t.duration))
  }
  info.trackCount = Math.max(Number(collection?.count_tracks) || 0, tracks.length)
  return preview
}

export const previewSodaShare = async (url: URL, request = fetch): Promise<SharePreview> => {
  const signal = AbortSignal.timeout(9000)
  const ref = await resolveSodaShare(url, request, signal)
  try {
    const response = await request(ref.officialUrl, { redirect: 'manual', signal, headers: { Accept: 'text/html' } })
    return parseSodaSharePage(await readHtml(response), ref)
  } catch {
    return { source: 'soda', type: ref.type, officialUrl: ref.officialUrl, metadataOnly: true, unavailable: true,
      info: { source: 'soda', id: ref.id, name: '', creator: '', trackCount: 0, pic: null }, list: [] }
  }
}
