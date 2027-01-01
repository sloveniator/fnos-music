// ---------------------------------------------------------------------------
// QQ音乐平台适配器（内置在线源 · 第十五轮新增）
//   背景：LenoMusic 的 sources.bin 是 LenoLang 字节码模块包（.lenm，AES 轻加密，
//   需 LenoLang 原生 modules.load_bytes 进程内加载，ABI=2），Node/Android 无该
//   运行时、不可移植（查证见 DESIGN.md 第 20 章）。其五源酷我/网易/酷狗/QQ/音乐库
//   中，音乐库是本地曲库治理（本项目已有），QQ 是我们唯一缺的在线源，故按公开
//   接口独立实现补齐，凑齐与 LenoMusic 同覆盖的「内置源组」。
//   搜索：u.y.qq.com musicu.fcg DoSearchForQQMusicDesktop（桌面端公开通道）；
//         失败回落 c.y.qq.com smartbox（联想接口，条数少但可用，实测 ~1s）。
//   直链：musicu.fcg vkey.GetVkeyServer 取 purl（免登录只给免费曲，VIP 返回空
//         purl → 抛错由解析链走洛雪外置兜底，与酷狗框架位同一语义）。
//   歌词：c.y.qq.com fcg_query_lyric_new（base64 LRC，实测可用）。
// ---------------------------------------------------------------------------

import type { OnlineItem, OnlineSearchResult } from './kw'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const REFERER = 'https://y.qq.com/'

const fetchJson = async (url: string, init?: RequestInit, timeoutMs = 10_000): Promise<any> => {
  const resp = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'User-Agent': UA, Referer: REFERER, Accept: 'application/json, text/plain, */*', ...(init?.headers || {}) },
  })
  if (!resp.ok) throw new Error(`QQ音乐上游返回 HTTP ${resp.status}`)
  return resp.json()
}

const musicu = (module: string, method: string, param: unknown): Promise<any> =>
  fetchJson('https://u.y.qq.com/cgi-bin/musicu.fcg', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ comm: { ct: 24, cv: 0 }, req: { module, method, param } }),
  })

const picOf = (albumMid: string): string | null =>
  albumMid ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg` : null

const toItem = (s: any): OnlineItem | null => {
  const mid = String(s?.mid || s?.songmid || '')
  if (!mid) return null
  const singers = Array.isArray(s.singer) ? s.singer.map((x: any) => x?.name).filter(Boolean).join('、') : ''
  return {
    source: 'qq',
    id: mid,
    name: String(s.name || s.songname || '未知歌曲'),
    singer: singers || String(s.singername || '未知歌手'),
    album: String(s.album?.name || s.albumname || ''),
    intervalMs: (parseInt(String(s.interval ?? '0'), 10) || 0) * 1000,
    pic: picOf(String(s.album?.mid || s.albummid || '')),
  }
}

/** QQ 搜索（单曲）：musicu 桌面搜索；通道不可用时回落 smartbox 联想 */
export const qqSearch = async (keyword: string, page: number, size: number): Promise<OnlineSearchResult> => {
  try {
    const j = await musicu('music.search.SearchCgiService', 'DoSearchForQQMusicDesktop', {
      num_per_page: size, page_num: page, query: keyword, search_type: 0,
    })
    const body = j?.req?.data?.body?.song
    const list = (Array.isArray(body?.list) ? body.list : []).map(toItem).filter(Boolean) as OnlineItem[]
    if (list.length) return { list, total: parseInt(String(body?.totalnum ?? list.length), 10) || list.length, page, size }
    throw new Error('QQ搜索无结果')
  } catch (e) {
    if (page > 1) throw e
    // smartbox 回落：只有第一页联想结果，够聚合搜索补位（去重后与他源合并）
    const j = await fetchJson(
      'https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?format=json&key=' + encodeURIComponent(keyword),
    )
    const songs: any[] = Array.isArray(j?.data?.song?.itemlist) ? j.data.song.itemlist : []
    const list = songs.map((s) => toItem({ mid: s.mid, name: s.name, singername: s.singer })).filter(Boolean) as OnlineItem[]
    if (!list.length) throw e
    return { list, total: list.length, page, size }
  }
}

/**
 * QQ 播放直链：vkey 通道免登录只下发免费曲 purl；VIP/版权曲 purl 为空，
 * 显式抛错让解析链走洛雪外置兜底（内置优先、外置兜底的分层语义）。
 */
export const qqPlayUrl = async (mid: string): Promise<string> => {
  if (!/^[A-Za-z0-9]{10,20}$/.test(mid)) throw new Error('QQ歌曲标识非法')
  const guid = String(Math.floor(Math.random() * 9e9) + 1e9)
  const j = await musicu('vkey.GetVkeyServer', 'GetVkey', {
    guid, songmid: [mid], songtype: [0], uin: '0', loginflag: 1, platform: '20',
  })
  const data = j?.req?.data
  const info = Array.isArray(data?.midurlinfo) ? data.midurlinfo[0] : null
  const purl = String(info?.purl || '')
  const sip = Array.isArray(data?.sip) && data.sip.length ? String(data.sip[0]) : 'https://ws.stream.qqmusic.qq.com/'
  if (!purl) throw new Error('QQ内置直链不可用（会员/版权曲，走外置音源兜底）')
  return sip + purl
}

/** QQ 歌词：fcg_query_lyric_new 返回 base64 LRC（+译文 trans） */
export const qqLyric = async (mid: string): Promise<{ lyric: string; tlyric: string }> => {
  if (!mid) return { lyric: '', tlyric: '' }
  try {
    const j = await fetchJson(
      'https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=' + encodeURIComponent(mid) +
      '&g_tk=5381&format=json&inCharset=utf8&outCharset=utf-8&platform=yqq.json',
    )
    const dec = (s: unknown): string => {
      const t = String(s || '')
      if (!t) return ''
      try { return Buffer.from(t, 'base64').toString('utf8') } catch { return t }
    }
    return { lyric: dec(j?.lyric), tlyric: dec(j?.trans) }
  } catch {
    return { lyric: '', tlyric: '' }
  }
}
