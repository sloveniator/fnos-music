// ---------------------------------------------------------------------------
// 酷狗音乐平台适配器（内置在线源 · 渠道框架 2026-12-22）
//   搜索：mobilecdn.kugou.com/api/v3/search/song 公开接口（带 UA/Referer 实测可用）
//   歌词：lyrics.kugou.com search/download（与 lyric-fallback.ts 共用通道，实测可用）
//   直链：酷狗公开直链端点当前实测失效（api.kugou.com/下载页失效，gateway 需签名 502），
//         故 kgPlayUrl 只做框架校验并明确抛出——播放时 onlineResolvePlayUrl 的 builtin
//         路捕获该异常后继续走第三方源竞速 / 会员曲兜底（见 index.ts）。
//   说明：本适配器提供"渠道身份 + 搜索 + 歌词"，为后续导入第三方源/接入可用端点
//         铺好骨架；不做 VIP/无损解锁，纯公开内容。
// ---------------------------------------------------------------------------

import type { OnlineItem, OnlineSearchResult, OnlineCollection, OnlineCollectionResult, OnlineCollectionDetail } from './kw'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

const kgPic = (raw: unknown): string | null => {
  const u = String(raw || '')
  // imgurl/union_cover 含 {size} 占位符（不替换上游 404）；https 实测可用
  return u ? u.replace('{size}', '400').replace(/^http:\/\//, 'https://') : null
}

const fetchText = async (url: string, headers: Record<string, string>, timeoutMs = 12_000): Promise<string> => {
  const resp = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'User-Agent': UA, Accept: '*/*', ...headers },
  })
  if (!resp.ok) throw new Error(`酷狗上游返回 HTTP ${resp.status}`)
  return resp.text()
}

/** 酷狗搜索（单曲）：mobilecdn 公开接口，返回 hash 作为播放标识 */
export const kgSearch = async (keyword: string, page: number, size: number): Promise<OnlineSearchResult> => {
  const url =
    'http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=' + encodeURIComponent(keyword) +
    '&page=' + page + '&pagesize=' + size + '&showtype=2'
  const text = await fetchText(url, { Referer: 'https://www.kugou.com/' })
  let j: any
  try { j = JSON.parse(text) } catch { throw new Error('酷狗搜索响应格式异常') }
  const data = j?.data || {}
  const total = parseInt(String(data.total ?? '0'), 10) || 0
  const infos: any[] = Array.isArray(data.info) ? data.info : []
  const list: OnlineItem[] = infos
    .filter((it) => it && it.hash)
    .map((it) => {
      const rawPic = String(it.trans_param?.union_cover || '')
      // union_cover 形如 http://imge.kugou.com/stdmusic/{size}/2023/xx.jpg，替换占位符
      const pic = kgPic(rawPic)
      return {
        source: 'kg',
        id: String(it.hash),
        name: String(it.songname || it.songname_original || '未知歌曲'),
        singer: String(it.singername || '未知歌手').replace(/、/g, '、'),
        album: String(it.album_name || ''),
        intervalMs: (parseInt(String(it.duration ?? '0'), 10) || 0) * 1000,
        pic,
      }
    })
  return { list, total, page, size }
}

/** 酷狗歌单搜索（special 通道，第五十七轮补齐平台入口） */
export const kgSearchPlaylists = async (keyword: string, page: number, size: number): Promise<OnlineCollectionResult> => {
  const url =
    'http://mobilecdn.kugou.com/api/v3/search/special?format=json&keyword=' + encodeURIComponent(keyword) +
    '&page=' + page + '&pagesize=' + size + '&showtype=2'
  const text = await fetchText(url, { Referer: 'https://www.kugou.com/' })
  let j: any
  try { j = JSON.parse(text) } catch { throw new Error('酷狗歌单搜索响应格式异常') }
  const data = j?.data || {}
  const infos: any[] = Array.isArray(data.info) ? data.info : []
  const list: OnlineCollection[] = infos
    .filter((it) => it && it.specialid)
    .map((it) => ({
      source: 'kg',
      id: String(it.specialid),
      name: String(it.specialname || '未知歌单'),
      creator: String(it.nickname || ''),
      trackCount: parseInt(String(it.songcount ?? '0'), 10) || 0,
      pic: kgPic(it.imgurl),
    }))
  return { list, total: parseInt(String(data.total ?? '0'), 10) || list.length, page, size }
}

/** 酷狗歌单详情：special/info 元信息 + special/song 曲目（hash 为播放标识） */
export const kgPlaylistDetail = async (id: string): Promise<OnlineCollectionDetail> => {
  if (!/^\d{1,16}$/.test(id)) throw new Error('酷狗歌单 id 非法')
  const infoText = await fetchText(
    'http://mobilecdn.kugou.com/api/v3/special/info?format=json&specialid=' + encodeURIComponent(id),
    { Referer: 'https://www.kugou.com/' },
  )
  let ij: any
  try { ij = JSON.parse(infoText) } catch { throw new Error('酷狗歌单不存在或已下架') }
  const r = ij?.data
  if (!r?.specialid) throw new Error('酷狗歌单不存在或已下架')
  const info: OnlineCollection = {
    source: 'kg',
    id: String(r.specialid),
    name: String(r.specialname || '未知歌单'),
    creator: String(r.nickname || ''),
    trackCount: parseInt(String(r.songcount ?? '0'), 10) || 0,
    pic: kgPic(r.imgurl),
  }
  const list: OnlineItem[] = []
  const seen = new Set<string>()
  for (let page = 1; page <= 3; page++) {
    const text = await fetchText(
      'http://mobilecdn.kugou.com/api/v3/special/song?format=json&specialid=' + encodeURIComponent(id) +
      '&page=' + page + '&pagesize=100&showtype=2',
      { Referer: 'https://www.kugou.com/' },
    )
    let j: any
    try { j = JSON.parse(text) } catch { break }
    const infos: any[] = Array.isArray(j?.data?.info) ? j.data.info : []
    if (!infos.length) break
    for (const it of infos) {
      const hash = String(it?.hash || '')
      if (!hash || seen.has(hash)) continue
      seen.add(hash)
      const filename = String(it.filename || '')
      const dash = filename.indexOf(' - ')
      list.push({
        source: 'kg',
        id: hash,
        name: String(it.songname || (dash > 0 ? filename.slice(dash + 3) : filename) || '未知歌曲'),
        singer: String(it.singername || (dash > 0 ? filename.slice(0, dash) : '') || '未知歌手'),
        album: String(it.album_name || ''),
        intervalMs: (parseInt(String(it.duration ?? '0'), 10) || 0) * 1000,
        pic: kgPic(it.trans_param?.union_cover),
      })
    }
    const total = parseInt(String(j?.data?.total ?? '0'), 10) || 0
    if (infos.length < 100 || (total && list.length >= total)) break
  }
  if (!list.length) throw new Error('酷狗歌单不存在或已下架')
  if (!info.trackCount) info.trackCount = list.length
  return { info, list }
}

/**
 * 酷狗播放直链框架位。
 * 当前公开直链端点实测不可用（见文件头），内置路无法给出可播直链；显式抛错让
 * onlineResolvePlayUrl 的 builtin 路捕获并继续走第三方源竞速 / 会员曲兜底。
 * 后续若拿到可用端点，在此实现即可，调用方无需改动。
 */
export const kgPlayUrl = async (_hash: string): Promise<string> => {
  throw new Error('酷狗内置直链暂不可用（框架位，请通过第三方音源解析）')
}

/**
 * 酷狗歌词：走 lyrics.kugou.com search → download（与 lyric-fallback 共用通道）。
 * @returns { lyric, tlyric }；失败返回空串，由调用方决定展示。
 */
export const kgLyric = async (hash: string): Promise<{ lyric: string; tlyric: string }> => {
  if (!hash) return { lyric: '', tlyric: '' }
  const searchUrl =
    'https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=' + encodeURIComponent(hash) +
    '&duration=0&lrctxt=1'
  const searchText = await fetchText(searchUrl, { Referer: 'https://www.kugou.com/' })
  let sj: any
  try { sj = JSON.parse(searchText) } catch { return { lyric: '', tlyric: '' } }
  const cand = Array.isArray(sj?.candidates) ? sj.candidates[0] : null
  if (!cand?.id || !cand?.accesskey) return { lyric: '', tlyric: '' }
  const dlUrl =
    'https://lyrics.kugou.com/download?ver=1&client=pc&id=' + encodeURIComponent(String(cand.id)) +
    '&accesskey=' + encodeURIComponent(String(cand.accesskey)) + '&fmt=lrc&decode=1'
  const dlText = await fetchText(dlUrl, { Referer: 'https://www.kugou.com/' })
  let dj: any
  try { dj = JSON.parse(dlText) } catch { return { lyric: '', tlyric: '' } }
  const content = typeof dj?.content === 'string' ? dj.content : ''
  // 酷狗 download 的 content 多为 base64；decode=1 时通常已解码，兼容两种
  let lyric = content
  if (/^[A-Za-z0-9+/=\r\n]+$/.test(content) && content.length % 4 === 0) {
    try { lyric = Buffer.from(content, 'base64').toString('utf8') } catch { /* 保留原文 */ }
  }
  return { lyric, tlyric: '' }
}
