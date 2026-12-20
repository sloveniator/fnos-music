// ---------------------------------------------------------------------------
// 内置在线源 registry（方案 B：服务端内置搜索客户端）
//   供 Web 播放器搜索/试听第三方公开音源；播放统一由 NAS 中转拉流，
//   不向浏览器暴露第三方地址，避免跨域/防盗链并统一走 Web 会话鉴权。
//   类型搜索：song（单曲）/ album（专辑）/ playlist（歌单）按源能力返回；
//   详情（曲目展开）能力以 capabilities 位暴露，前端据此渲染操作。
// ---------------------------------------------------------------------------

import { kwSearch, kwPlayUrl, kwParseJSON, kwSearchAlbums, kwSearchPlaylists, kwSearchArtists, kwPlaylistDetail } from './kw'
import type { OnlineItem, OnlineSearchResult, OnlineCollection, OnlineCollectionResult, OnlineCollectionDetail } from './kw'
import { wySearch, wyPlayUrl, wyLyric, WY_BOARDS, wyBoardList, wySearchAlbums, wySearchPlaylists, wySearchArtists, wyAlbumDetail, wyPlaylistDetail } from './wy'
import { platformPlaylists, platformPlaylistsHint } from './plaza'
import { mgSearch, mgPlayUrl, mgLyric, mgSearchPlaylists, mgSearchArtists, mgPlaylistDetail } from './mg'
import {
  sodaSearch, sodaPlayUrl, sodaLyric, sodaSearchAlbums, sodaSearchPlaylists, sodaSearchArtists,
  sodaAlbumDetail, sodaPlaylistDetail, SODA_REFERER, SODA_AUDIO_EXT,
  extractSodaAuth, sodaUrlNeedsDecrypt, decryptSodaStream,
} from './soda'
import { getSettings } from '@/library'
import { accessLog } from '@/utils/log4js'
import { iterateUserSourceUrls } from './user-source'
import { probePlayableUrl } from './probe'
import { findSodaShare, previewSodaShare } from './share-link'

/** 平台定义（注册即候选，启用与否由管理后台 settings.onlineSources 决定） */
export interface OnlineSourceDef {
  id: string
  name: string
  search: (keyword: string, page: number, size: number) => Promise<OnlineSearchResult>
  resolvePlayUrl: (id: string) => Promise<string>
  /** 可选：歌词（LRC 明文；实现返回空串表示无歌词/接口不可用） */
  lyric?: (id: string) => Promise<{ lyric: string; tlyric: string }>
  /** 可选：榜单目录 */
  boards?: () => { id: string; name: string }[]
  /** 可选：榜单曲目 */
  boardList?: (bid: string, limit: number) => Promise<OnlineSearchResult>
  /** 可选：专辑搜索 */
  searchAlbums?: (keyword: string, page: number, size: number) => Promise<OnlineCollectionResult>
  /** 可选：歌单搜索 */
  searchPlaylists?: (keyword: string, page: number, size: number) => Promise<OnlineCollectionResult>
  /** 可选：歌手搜索（结果复用集合结构，trackCount = 歌曲数） */
  searchArtists?: (keyword: string, page: number, size: number) => Promise<OnlineCollectionResult>
  /** 可选：专辑曲目详情 */
  albumDetail?: (id: string) => Promise<OnlineCollectionDetail>
  /** 可选：歌单曲目详情 */
  playlistDetail?: (id: string) => Promise<OnlineCollectionDetail>
  /**
   * 可选：音频容器扩展名（不带点），落盘/下载命名用；缺省 mp3。
   * 汽水免登录档位是 m4a，必须显式声明，否则会被存成 .mp3 的 m4a 内容。
   */
  audioExt?: string
}

const REGISTRY: Record<string, OnlineSourceDef> = {
  kw: {
    id: 'kw', name: '酷我音乐', search: kwSearch, resolvePlayUrl: kwPlayUrl,
    searchAlbums: kwSearchAlbums, searchPlaylists: kwSearchPlaylists, searchArtists: kwSearchArtists,
    // 专辑详情接口受反爬限制（不注册）；歌单详情改走 nplserver pl.svc，免鉴权可用
    playlistDetail: kwPlaylistDetail,
  },
  wy: {
    id: 'wy',
    name: '网易云音乐',
    search: wySearch,
    resolvePlayUrl: wyPlayUrl,
    lyric: wyLyric,
    boards: () => WY_BOARDS.map((b) => ({ id: b.bangid, name: b.name })),
    boardList: (bid, limit) => wyBoardList(bid, limit),
    searchAlbums: wySearchAlbums, searchPlaylists: wySearchPlaylists, searchArtists: wySearchArtists,
    albumDetail: wyAlbumDetail, playlistDetail: wyPlaylistDetail,
  },
  mg: {
    id: 'mg', name: '咪咕音乐', search: mgSearch, resolvePlayUrl: mgPlayUrl, lyric: mgLyric,
    searchPlaylists: mgSearchPlaylists, searchArtists: mgSearchArtists,
    // 歌单详情走 resourceinfo.do + resource/playlist/song/v2.0（两个通道都免签名），
    // 专辑没有对应的公开通道（且 mg 未注册专辑搜索），所以只开 playlist-detail
    playlistDetail: mgPlaylistDetail,
  },
  soda: {
    id: 'soda',
    name: '汽水音乐',
    search: sodaSearch,
    resolvePlayUrl: sodaPlayUrl,
    lyric: sodaLyric,
    searchAlbums: sodaSearchAlbums, searchPlaylists: sodaSearchPlaylists, searchArtists: sodaSearchArtists,
    albumDetail: sodaAlbumDetail, playlistDetail: sodaPlaylistDetail,
    audioExt: SODA_AUDIO_EXT,
    // 免登录无公开榜单接口，故不注册 boards/boardList 能力（见 soda.ts 头注释）
  },
}

const KNOWN_IDS = Object.keys(REGISTRY)

/** 当前启用的在线源（settings 开关） */
const enabledIds = (): string[] => {
  const on = Array.isArray(getSettings().onlineSources) ? getSettings().onlineSources : []
  return on.filter((id) => !!REGISTRY[id])
}

/**
 * 源能力位（前端据此显示搜索类型 tabs / 详情 / 导入）。
 * 搜索能力按类型细拆；详情能力按「专辑/歌单」细拆，因为同一源可能只有一种能展开
 * （如酷我：歌单可展开、专辑接口反爬），粗粒度的 detail 已不够用。
 */
const sourceAbilities = (def: OnlineSourceDef): string[] => {
  const a: string[] = ['search']
  if (def.boards && def.boardList) a.push('boards')
  if (def.searchAlbums) a.push('albums')
  if (def.searchPlaylists) a.push('playlists')
  if (def.searchArtists) a.push('artists')
  if (def.albumDetail) a.push('album-detail')
  if (def.playlistDetail) a.push('playlist-detail')
  // 兼容位：专辑 + 歌单都能展开才算完整 detail/import（导入链接也要求两种详情都在）
  if (def.albumDetail && def.playlistDetail) a.push('detail', 'import')
  return a
}

/**
 * 推荐歌单 / 平台歌单（在线音乐页默认视图「歌单广场」）：
 *   wy 走官方推荐歌单（每日轮换）；kw/mg/soda 无公开推荐端点，改用热门标签拼
 *   （见 ./plaza）。batch 只在标签拼法里有意义，wy 忽略。
 */
export const onlineRecPlaylists = async (source: string, limit: number, batch = 0): Promise<OnlineCollection[]> =>
  platformPlaylists(source, batch, limit)

/** 平台歌单的来源说明（页头小字） */
export const onlineRecHint = (source: string): string => platformPlaylistsHint(source)

export const onlineSources = (): { id: string; name: string; enabled: boolean; lyric: boolean; boards: boolean; abilities: string[] }[] =>
  KNOWN_IDS.map((id) => ({
    id,
    name: REGISTRY[id].name,
    enabled: enabledIds().includes(id),
    lyric: !!REGISTRY[id].lyric,
    boards: !!REGISTRY[id].boards,
    abilities: sourceAbilities(REGISTRY[id]),
  }))

export const isOnlineSource = (source: string): boolean => enabledIds().includes(source)

/** 全部内置源 id（**含被后台停用的**）：用于识别一个 source 字符串是否是我们认识的音源 */
export const onlineSourceIds = (): string[] => KNOWN_IDS

export const onlineSearch = async (source: string, keyword: string, page: number, size: number) => {
  if (!isOnlineSource(source)) throw new Error('在线源未启用或不存在：' + source)
  return REGISTRY[source].search(keyword, page, size)
}

export const onlineSearchAlbums = async (source: string, keyword: string, page: number, size: number) => {
  if (!isOnlineSource(source) || !REGISTRY[source].searchAlbums) throw new Error('该源不支持专辑搜索')
  return REGISTRY[source].searchAlbums!(keyword, page, size)
}

export const onlineSearchPlaylists = async (source: string, keyword: string, page: number, size: number) => {
  if (!isOnlineSource(source) || !REGISTRY[source].searchPlaylists) throw new Error('该源不支持歌单搜索')
  return REGISTRY[source].searchPlaylists!(keyword, page, size)
}

// 跨源单曲去重的行标识（歌名 + 歌手）。与 downloads/queue.ts 的 dlRowKey 同语义，
// 但独立实现以避免 online → downloads 的反向依赖（queue.ts 已 import @/online）。
// 归一化规则对齐：小写、去空白、歌手侧去括号附注、去常见标点。
const mergeKey = (name: string, singer: string): string => {
  const norm = (s: string, stripBracket = false): string => {
    let t = String(s ?? '').toLowerCase().replace(/[\s\u3000]+/g, '')
    if (stripBracket) t = t.replace(/[（(【\[][^）)】\]]*[）)】\]]/g, '')
    return t.replace(/[·・.,，、;；:：!！?？'"’‘“”`~^&+*#@$%|/\\\-–—_]/g, '')
  }
  return norm(name) + '|' + norm(singer, true)
}

/**
 * 全源搜索合并：各源独立分页（失败平台可单独重试同一页），单曲按「歌名|歌手」跨源去重。
 * 同一首歌多源命中时只保留一行，来源取首次出现（源顺序即 REGISTRY 注册顺序 kw→wy→mg→soda，
 * 与下载搜索的 SRC_PRIORITY 一致）；歌单/专辑/歌手等集合类型不做跨源去重（id 空间不同，
 * 同名歌单属于不同平台，合并反而丢信息）。
 */
export const mergeOnlineSearch = async <T extends { source?: string }>(
  inputs: { source: string; page: number; search: () => Promise<{ list: T[]; total: number; size: number }> }[],
  dedupe = false,
) => {
  const results = await Promise.all(inputs.map(async ({ source, page, search }) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const result = await Promise.race([Promise.resolve().then(search), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), 7000)
      })])
      const next = page < 9999 && result.size > 0 && page * result.size < result.total ? page + 1 : null
      return { source, list: result.list, next, status: result.list.length ? 'ok' as const : 'empty' as const }
    } catch {
      return { source, list: [] as T[], next: page, status: 'failed' as const }
    } finally { if (timer) clearTimeout(timer) }
  }))
  let list = results.flatMap(r => r.list)
  if (dedupe) {
    const seen = new Set<string>()
    list = list.filter((item) => {
      const key = mergeKey(String((item as any).name ?? ''), String((item as any).singer ?? ''))
      if (!key.replace('|', '')) return true
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }
  return { list, perSource: results.map(({ source, next, status }) => ({ source, next, status })) }
}

export const onlineSearchAll = (type: 'song' | 'playlist', keyword: string, page: number, size: number, cursor?: Record<string, number>) => {
  const tasks = enabledIds().flatMap(source => {
    const adapter = REGISTRY[source]
    const search = type === 'playlist' ? adapter.searchPlaylists : adapter.search
    const p = cursor ? (Object.hasOwn(cursor, source) ? cursor[source] : 0) : page
    return search && p ? [{ source, page: p, search: () => search(keyword, p, size) as Promise<{ list: (OnlineItem | OnlineCollection)[]; total: number; size: number }> }] : []
  })
  // 单曲跨源按「歌名|歌手」去重；歌单不去重（各平台 id 空间独立，同名歌单是不同对象）
  return mergeOnlineSearch(tasks, type === 'song')
}

export const onlineSearchArtists = async (source: string, keyword: string, page: number, size: number) => {
  if (!isOnlineSource(source) || !REGISTRY[source].searchArtists) throw new Error('该源不支持歌手搜索')
  return REGISTRY[source].searchArtists!(keyword, page, size)
}

export const onlineCollection = async (source: string, type: 'album' | 'playlist', id: string): Promise<OnlineCollectionDetail> => {
  if (!isOnlineSource(source)) throw new Error('在线源未启用或不存在：' + source)
  const fn = type === 'album' ? REGISTRY[source].albumDetail : REGISTRY[source].playlistDetail
  if (!fn) throw new Error('该源暂不支持展开' + (type === 'album' ? '专辑' : '歌单') + '详情')
  return fn(id)
}

export const onlineResolvePlayUrl = async (source: string, id: string): Promise<string> => {
  if (!isOnlineSource(source)) throw new Error('在线源未启用或不存在：' + source)
  // 第三方 JS 源优先（服务端承载；用户确认过的脚本），但必须逐个探活：
  // 脚本返回字符串 ≠ 地址可用（实测有整站 404 的通道），死链会让 <audio> 报错并触发自动跳歌。
  // 探活失败只淘汰当前候选，继续尝试后续已启用源；全部失败后才回退内置适配器。
  for await (const attempt of iterateUserSourceUrls(source, id)) {
    if (await probePlayableUrl(attempt.url, onlineStreamReferer(source))) return attempt.url
    accessLog.warn(`第三方直链不可用，尝试下一个源：source=${source} rid=${id} via=${attempt.via} url=${attempt.url.substring(0, 120)}`)
  }
  return REGISTRY[source].resolvePlayUrl(id)
}

/** 在线歌词（源不支持/接口失败时返回空文本，由调用方决定展示） */
export const onlineLyric = async (source: string, id: string): Promise<{ lyric: string; tlyric: string }> => {
  if (!isOnlineSource(source) || !REGISTRY[source].lyric) return { lyric: '', tlyric: '' }
  try {
    return await REGISTRY[source].lyric!(id)
  } catch {
    return { lyric: '', tlyric: '' }
  }
}

export const onlineBoards = (source: string): { id: string; name: string }[] => {
  if (!isOnlineSource(source) || !REGISTRY[source].boards) return []
  return REGISTRY[source].boards!()
}

export const onlineBoardList = async (source: string, bid: string, limit: number): Promise<OnlineSearchResult> => {
  if (!isOnlineSource(source) || !REGISTRY[source].boardList) throw new Error('该源不支持榜单')
  return REGISTRY[source].boardList!(bid, limit)
}

/**
 * 粘贴分享链接导入歌单/专辑。
 * 自动识别平台（网易云 / 酷我 / 咪咕）与类型（playlist / album），
 * 仅当该源提供详情能力时返回曲目列表。
 */
export const importOnlineUrl = async (rawUrl: string) => {
  const url = String(rawUrl).trim()
  const soda = findSodaShare(url)
  if (soda) return previewSodaShare(soda)

  // 网易云 / 酷我 / 咪咕：路径段重名（都是 playlist / album），所以**不能**把三个平台
  // 拼在一条正则里再按分组内容判源——那样第一个分支会把后两个吃掉（咪咕链接被当成
  // 网易云 id 去查，必然 502）。这里改成按域名分别匹配，各自带自己的平台与类型语义。
  const wy =
    /(?:music\.163\.com\/(?:#\/)?|y\.music\.163\.com\/m\/)(playlist|album)\?(?:[^#]*&)?id=(\d{1,16})/i.exec(url) ||
    /(?:music\.163\.com\/(?:#\/)?|y\.music\.163\.com\/m\/)(playlist|album)\/(\d{1,16})/i.exec(url)
  const kw = /kuwo\.cn\/(playlist_detail|album_detail)\/(\d{1,16})/i.exec(url)
  const mg = /music\.migu\.cn\/v3\/music\/(playlist|album)\/(\d{1,16})/i.exec(url)

  let source = ''
  let type: 'album' | 'playlist' = 'playlist'
  let id = ''
  if (wy) {
    source = 'wy'
    type = wy[1].toLowerCase() as 'album' | 'playlist'
    id = wy[2]
  } else if (kw) {
    source = 'kw'
    type = kw[1].toLowerCase().indexOf('album') === 0 ? 'album' : 'playlist'
    id = kw[2]
  } else if (mg) {
    source = 'mg'
    type = mg[1].toLowerCase() as 'album' | 'playlist'
    id = mg[2]
  } else {
    throw new Error('无法识别的分享链接（支持网易云/酷我/咪咕/汽水的歌单或专辑链接）')
  }

  if (!isOnlineSource(source)) throw new Error('该平台的在线源未启用（管理后台「在线音乐源」可开启）')
  const def = REGISTRY[source]
  const fn = type === 'album' ? def.albumDetail : def.playlistDetail
  if (!fn) throw new Error('该平台暂不支持导入' + (type === 'album' ? '专辑' : '歌单') + '（接口受限）')
  const detail = await fn(id)
  return { source, type, info: detail.info, list: detail.list }
}

export { kwParseJSON }
export type { OnlineItem, OnlineCollection }

// FM 电台（汽水听歌模式 → 频道）：目录 + 频道曲流
export { fmChannels, fmChannel, fmNext, fmPoolSize, fmClearChannelCache, fmClearPoolCache, fmClearSourceProbe, isFmTab } from './fm'
export type { FmChannel, FmNextResult } from './fm'

/**
 * 拉流（<audio> 经 NAS 代理）时上游需要的 Referer。
 * 缺省沿用酷我（历史行为，网易云/咪咕直链也接受）；汽水直链在 douyinvod，
 * 实测会 403 拒绝酷我/网易 Referer，只有不带或带抖音自家 Referer 才放行。
 */
export const onlineStreamReferer = (source: string): string =>
  source === 'soda' ? SODA_REFERER : 'http://www.kuwo.cn/'

/**
 * 服务端下载时上游需要的 Referer。
 * 缺省沿用网易云（历史行为）；汽水同上必须换成抖音 Referer。
 */
export const onlineDownloadReferer = (source: string): string =>
  source === 'soda' ? SODA_REFERER : 'https://music.163.com/'

/** 该在线源的音频容器扩展名（落盘 / 下载命名用），缺省 mp3 */
export const onlineAudioExt = (source: string): string => REGISTRY[source]?.audioExt ?? 'mp3'

/**
 * 在线流解密（下载 / 中转层在拉完整包后调用）。
 *
 * 只有汽水且直链带 #soda-auth= 密钥时才解密；其他源、或明文流（无密钥）原样返回。
 * 解密失败不致命：回退原始流并告警（见 soda.decryptSodaStream）。
 *
 * 可达性（2026-12-20 实测）：web 路径（seo_track）PlayAuth 恒为空；加密流由 L2
 * （track_v2 + 内嵌 bdms.node 签名，见 soda-sign.ts）产出——VIP 曲整曲 5 档均带 PlayAuth。
 * 即会员 VIP 曲现在会真正触发此解密管道；明文流（无密钥）仍原样返回。
 */
export const onlineMaybeDecrypt = (
  source: string,
  url: string,
  buf: Buffer,
  onWarn?: (msg: string) => void,
): Buffer => {
  if (source !== 'soda') return buf
  const playAuth = extractSodaAuth(url)
  if (!playAuth) return buf
  return decryptSodaStream(buf, playAuth, onWarn)
}

/** 该在线源直链是否带解密密钥（#soda-auth=）；非汽水源恒 false。供下载/中转层判断是否走整包解密路径。 */
export const onlineUrlNeedsDecrypt = (source: string, url: string): boolean =>
  source === 'soda' && sodaUrlNeedsDecrypt(url)

/** 对已拉到的完整流解密（从 URL fragment 取密钥）。无密钥时原样返回。 */
export const onlineDecryptStream = (buf: Buffer, url: string, onWarn?: (msg: string) => void): Buffer => {
  const playAuth = extractSodaAuth(url)
  if (!playAuth) return buf
  return decryptSodaStream(buf, playAuth, onWarn)
}
