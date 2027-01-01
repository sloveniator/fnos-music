// Spotify 公开歌单导入（第九轮，功能规格参考 openspot-music-app 的
// 「Import from Spotify」；MIT 许可，Copyright (c) 2025 Jash Gro）。
// 独立实现：只读 Spotify 官方 embed 公开页的曲目清单（歌名/歌手），
// 不使用第三方 transfer 服务、不携带任何 Cookie/令牌；匹配与落库走本应用
// 既有在线源搜索与歌单在线快照。私有歌单/地区限制时官方页不给清单，
// 如实报错，不绕过。

export interface SpotifyTrack { name: string; singer: string; durationMs: number }
export interface SpotifyPlaylistPreview { name: string; tracks: SpotifyTrack[] }

const clean = (v: unknown, max: number): string =>
  String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().substring(0, max)

/** 从分享链接/URI 中提取 playlist id；非 Spotify 歌单链接返回 null */
export const spotifyPlaylistId = (raw: string): string | null => {
  const s = String(raw ?? '').trim()
  const m = /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?playlist\/|spotify:playlist:)([A-Za-z0-9]{10,32})/.exec(s)
  return m ? m[1] : null
}

const findTrackList = (node: unknown, depth = 0): { name: string; tracks: SpotifyTrack[] } | null => {
  if (!node || typeof node !== 'object' || depth > 12) return null
  const o = node as Record<string, unknown>
  const list = o.trackList
  if (Array.isArray(list) && list.length) {
    const tracks = list.flatMap((t: any) => {
      const name = clean(t?.title ?? t?.name, 200)
      if (!name) return []
      return [{
        name,
        singer: clean(t?.subtitle ?? t?.artist ?? t?.artists?.[0]?.name, 200),
        durationMs: Math.max(0, Math.round(Number(t?.duration ?? t?.durationMs) || 0)),
      }]
    })
    if (tracks.length) return { name: clean(o.name ?? o.title, 200), tracks }
  }
  for (const v of Object.values(o)) {
    const hit = findTrackList(v, depth + 1)
    if (hit) return hit
  }
  return null
}

/** 读取公开歌单 embed 页并解析曲目清单（上限 100 首，超出截断并由调用方提示） */
export const previewSpotifyPlaylist = async (rawUrl: string): Promise<SpotifyPlaylistPreview> => {
  const id = spotifyPlaylistId(rawUrl)
  if (!id) throw new Error('请粘贴 Spotify 公开歌单链接（open.spotify.com/playlist/…）')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 12000)
  let html: string
  try {
    const r = await fetch('https://open.spotify.com/embed/playlist/' + id, {
      signal: ctrl.signal,
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; GusiMusic/1.0)', accept: 'text/html' },
    })
    if (!r.ok) throw new Error('Spotify 公开页返回 ' + r.status + '，歌单可能为私有或受地区限制')
    html = await r.text()
  } catch (e: any) {
    if (e?.name === 'AbortError') throw new Error('读取 Spotify 公开页超时')
    throw e
  } finally { clearTimeout(timer) }
  const m = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html)
  if (m) {
    try {
      const hit = findTrackList(JSON.parse(m[1]))
      if (hit) return { name: hit.name || 'Spotify 歌单', tracks: hit.tracks.slice(0, 100) }
    } catch { /* 落到下方如实报错 */ }
  }
  throw new Error('未从 Spotify 公开页读到曲目清单（歌单可能为私有或需要登录）')
}
