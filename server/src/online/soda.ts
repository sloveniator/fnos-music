// ---------------------------------------------------------------------------
// 汽水音乐（Soda Music / 抖音音乐）适配器 —— L1：全程免登录（不带 Cookie，不做解密）
//   搜索：api.qishui.com/luna/search/{track|album|playlist}（Android 客户端参数，免签名）
//         ⚠ 2026-12-19 实测：track 子路由失效（任意参数一律 200 + 空 body，连缺 q 也不报错），
//         album/playlist 仍存活（无命中返回 extra.empty_search）。FM 建池已有降级兜底。
//   歌词：beta-luna.douyin.com/luna/h5/seo_track（web 免登录接口，LRC 明文）
//   播放：seo_track → 顶层 track_player.url_player_info → PlayInfoList[].MainPlayUrl
//         （track_player 在响应顶层，seo_track 内没有；2026-12-19 真实 id 复测确认）
//         免登录档位为 m4a / medium（≈64kbps），字节实测为明文 ftypM4A（无 senc），
//         可直接拉流（Range 206），无需 DRM 解密。
//   专辑：music.douyin.com/qishui/share/album 服务端渲染页 → _ROUTER_DATA.loaderData.album_page
//   歌单：api.qishui.com/luna/pc/playlist/detail（PC 参数 + cursor 分页）
//   封面：p3-luna.douyinpic.com/img/<uri>~<template_prefix>-resize:300:300.jpg
//
// L1 策略：只上架「免费全曲」，不做受限试听。
//   实测 label_info.only_vip_playable === true ⟺ 免登录只给 30/56/60s 试听片段
//   （周杰伦原版等独家曲目）；为真的一律从搜索/专辑/歌单结果里过滤，
//   解析直链时再按实际流时长二次校验，仅片段则报错，避免把试听片段当全曲落盘。
//   落盘容器 m4a：不写 ID3/MP4 标签（L1 最省事档位），曲库按「歌手/专辑/文件名」识别。
//
// 未实现 · 排行榜/榜单（实测无公开端点，故不注册 boards 能力）：
//   /luna/search/{chart|rank|billboard|toplist|hot...} 一律 ERR_INVALID_PARAM
//   （该路由白名单只有 track/album/artist/playlist）；/luna/pc/ 下 60+ 个榜单候选路径
//   全部 404；beta-luna/luna/h5/seo_* 只有 seo_track；分享页前端 chunk 也只调 seo_track。
//   榜单只能走客户端私有接口（与 L2 同源），留待 L2 一起评估。
//
// L2 签名器（x-helios/x-medusa/x-argus）取证结论（2026-12-19 实测，搜索恢复评估）：
//   结论：当前搜索失效【不是缺签名】，做 L2 签名器救不回来，故搜索侧不依赖签名器。
//   （2026-12-20 更新：签名器已由内嵌 bdms.node 实现，见 soda-sign.ts 与下方 resolveL2，
//    用于 VIP 整曲取流；但 search/* 失效与签名无关的结论不变。）
//   证据链（全部 api.qishui.com/luna/search/*，ANDROID_UA）：
//     1) search/track 返回 200 + 0 字节，响应头 X-Dsa-Origin-Status: 200 —— 源站自己返回空，
//        不是网关拦截、不是签名拒绝（签名失败会带 status_code 错误体，而非空 body）。
//     2) search/album|playlist|artist 返回 133 字节 {"extra":{"empty_search":1}} —— 路由活着
//        但搜不到东西；用「周杰伦」「晴天」等必然有命中的词、换完整 PC 参数仍 empty_search。
//     3) 不存在的 search/trackXXX 也返回同样 133 字节兜底 —— 唯独 track 是 0 字节，
//        说明 track 子路由的 handler 被上游主动改成返回空，是服务端行为变更。
//     4) 加占位签名头（x-argus/x-ladon/x-gorgon/X-Bogus/a_bogus/msToken）一律救不活（仍 0 字节）。
//     5) 同域 playlist/detail、beta-luna 的 seo_track 无签名也正常返回数据 —— 签名并非全局必需。
//     6) www.qishui.com/luna/search/track 返回 SPA 壳（HTML），不是 JSON，换域名无济于事。
//     7) npm 无官方 bdms.node / metasecml / X-Bogus 系签名包（唯一相关 qishui-music-api 是车机协议）。
//   推论：search 数据返回能力在上游服务端整体丧失；签名器只可能影响「带签名才返回」的接口，
//   而 search/* 连 album 这种无需签名的路由都空，故签名器不是搜索恢复的钥匙。
//   真要恢复搜索，需拿到真实汽水 App 抓包，确认它请求 search/track 时是否带了某个我们没复现的
//   参数/头（而非盲目实现 bdms.node）。榜单同理，只能走客户端私有接口。
// ---------------------------------------------------------------------------

import crypto from 'node:crypto'
import type { OnlineItem, OnlineSearchResult, OnlineCollection, OnlineCollectionResult, OnlineCollectionDetail } from './kw'
import { getSodaCookie, vipActive, probeSodaVip } from './soda-auth'
import { sodaQrStatus, sodaQrTicketHeaders } from './soda-qr'
import { ensureBdmsInit, signTrackV2 } from './soda-sign'

/** 拉取上游音频流时需要的 Referer（douyinvod 会 403 拒绝酷我/网易 Referer） */
export const SODA_REFERER = 'https://music.douyin.com/'

/** 该源音频容器扩展名（落盘 / 下载命名用） */
export const SODA_AUDIO_EXT = 'm4a'

const ANDROID_UA =
  'com.luna.music/100198030 (Linux; U; Android 15; zh_CN_#Hans; ABR-AL80; Build/V417IR;tt-ok/3.12.13.19)'
const PC_UA = 'LunaPC/3.3.0(359450208)'
const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36'
const H5_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1'

const SEARCH_BASE = 'https://api.qishui.com/luna/search'
const SUG_PATH = 'https://api.qishui.com/luna/pc/sug'
const PLAYLIST_DETAIL = 'https://api.qishui.com/luna/pc/playlist/detail'
const SEO_TRACK = 'https://beta-luna.douyin.com/luna/h5/seo_track'
/** App 端点：VIP 整曲藏在这里，需 x-helios/x-medusa 签名 + 会员 Cookie（第十六阶段） */
const TRACK_V2 = 'https://api.qishui.com/luna/pc/track_v2'
const ALBUM_SHARE = 'https://www.qishui.com/share/album'
const IMG_BASE = 'https://p3-luna.douyinpic.com/img/'

const TRACK_ID_RE = /^\d{1,24}$/

/** Android 搜索通道参数（浏览器 UA 会被判为 web 端，搜索接口需要客户端身份） */
const androidParams = (): Record<string, string> => ({
  device_platform: 'android', os: 'android', ssmix: 'a', aid: '386088',
  app_name: 'luna', version_code: '100198030', version_name: '19.8.0',
  manifest_version_code: '100198030', update_version_code: '100198030',
  resolution: '1080*1920', dpi: '480', device_type: 'ABR-AL80', device_brand: 'HUAWEI',
  language: 'zh', os_api: '35', os_version: '15', ac: 'wifi', device_model: 'ABR-AL80',
  package: 'com.luna.music', iid: '2204957404569386', device_id: '2204957404565290',
})

/** PC 通道参数（歌单详情等 pc 接口需要 windows 端身份） */
const pcParams = (): Record<string, string> => {
  const now = Date.now()
  const deviceId = String(now)
  return {
    aid: '386088', app_name: 'luna_pc', region: 'cn', geo_region: 'cn', os_region: 'cn', sim_region: '',
    device_id: deviceId, cdid: '', iid: String(now + 1), version_name: '3.3.0', version_code: '30030000',
    channel: 'official', build_mode: 'master', network_carrier: '', ac: 'wifi', tz_name: 'Asia/Shanghai',
    resolution: '', device_platform: 'windows', device_type: 'Windows', os_version: 'Windows 11',
    fp: deviceId,
  }
}

const qs = (p: Record<string, string>): string =>
  Object.keys(p).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(p[k])).join('&')

/**
 * @param body 可选 POST 体（对象会被 JSON 序列化）。传了即走 POST——
 *             discover/mix 只认 POST（GET 一律 404，2026-12-20 复测），既有调用方不传 body 保持 GET 不变。
 */
const fetchText = async (
  url: string,
  headers: Record<string, string>,
  timeoutMs = 12_000,
  body?: Record<string, unknown>,
): Promise<string> => {
  const resp = await fetch(url, {
    method: body ? 'POST' : 'GET',
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'follow',
    headers: { Accept: '*/*', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!resp.ok) throw new Error(`汽水接口 HTTP ${resp.status}`)
  return resp.text()
}

const fetchJson = async (
  url: string,
  headers: Record<string, string>,
  timeoutMs = 12_000,
  body?: Record<string, unknown>,
): Promise<any> => {
  const text = await fetchText(url, headers, timeoutMs, body)
  try {
    return JSON.parse(text)
  } catch {
    // 2026-12-19 实测：search/track 子路由失效后返回 200 + 空 body（JSON.parse('') 抛错）。
    // 空 body 是「接口失效」而非「响应格式变更」，给明确错误便于全源搜索降级。
    if (!text.trim()) {
      const e = new Error('汽水搜索接口已失效（上游返回空响应），请改用其他音源') as Error & { sodaSearchUnavailable?: boolean }
      e.sodaSearchUnavailable = true
      throw e
    }
    throw new Error('汽水接口返回非 JSON（接口可能已变更）')
  }
}

// ------------------------------ 字段映射 ------------------------------

const artistsOf = (raw: any): string => {
  const arr: any[] = Array.isArray(raw) ? raw : []
  const names = arr
    .map((a) => String(a?.name ?? a?.user_info?.nickname ?? a?.nickname ?? '').trim())
    .filter(Boolean)
  return names.join('、')
}

/**
 * 封面：url_cover 里 urls 是图床前缀、uri 是对象名、template_prefix 是处理模板。
 * 拼成 <前缀><uri>~<模板>-resize:WxH.jpg（实测 200 image/jpeg；不带模板会 400）。
 */
const sodaPic = (img: any): string | null => {
  const uri = String(img?.uri ?? '').trim()
  const prefix = String(img?.template_prefix ?? '').trim()
  const base = Array.isArray(img?.urls) ? String(img.urls[0] ?? '').trim() : ''
  if (uri && prefix) return `${IMG_BASE}${uri}~${prefix}-resize:300:300.jpg`
  if (uri && base) return base.replace(/\/?$/, '/') + uri
  return null
}

/** 仅 VIP 可播 = 免登录只给试听片段 */
const isFreeFull = (labelInfo: any): boolean => !(labelInfo && labelInfo.only_vip_playable === true)

/**
 * VIP 可见性判定（同步读缓存 + 触发后台探测，不等待）。
 * 会员到期后 Cookie 文件仍在，不能只看文件存在：第 17 阶段改为读 vipActive() 的有效性缓存。
 * probeSodaVip 在 TTL 内/并发中自动跳过，热路径调用开销可忽略；探测结果下一次请求生效。
 */
/**
 * 第五十四轮分级定版：普通汽水登录播免费全曲，会员登录解锁 VIP。
 * guest=未登录（免费全曲池）/ free=普通账号（免费全曲）/ vip=会员（保留 VIP 曲+高音质）。
 * 会员判定合并扫码 profile.isVip 与 Cookie 有效性缓存（此前只认 Cookie，扫码会员不解锁）。
 */
export type SodaTier = 'guest' | 'free' | 'vip'
export const sodaTier = (): SodaTier => {
  void probeSodaVip()
  const qr = sodaQrStatus()
  if (qr.profile?.isVip || vipActive()) return 'vip'
  if (qr.loggedIn || getSodaCookie()) return 'free'
  return 'guest'
}
const vipGate = (): boolean => sodaTier() === 'vip'

/**
 * track 实体 → 列表项。
 * keepVip=true（会员有效性缓存判定）时保留 only_vip_playable 曲目：会员可播；会员到期后
 * probeSodaVip 探测到「业务拒绝/非会员」→ 缓存 isVip=false → keepVip 变 false → VIP 曲消失。
 * 网络异常时保守保留上次结论，不误隐藏。
 */
const toItem = (track: any, fallbackAlbum = '', keepVip = false): OnlineItem | null => {
  const id = String(track?.id ?? '').trim()
  if (!TRACK_ID_RE.test(id)) return null
  if (!isFreeFull(track?.label_info) && !keepVip) return null
  return {
    source: 'soda',
    id,
    name: String(track?.name ?? '未知歌曲'),
    singer: artistsOf(track?.artists) || '未知歌手',
    album: String(track?.album?.name ?? fallbackAlbum ?? ''),
    intervalMs: parseInt(String(track?.duration ?? '0'), 10) || 0,
    pic: sodaPic(track?.album?.url_cover),
  }
}

const mapItems = (tracks: any[], fallbackAlbum = ''): OnlineItem[] => {
  const keepVip = vipGate()
  return tracks.map((t) => toItem(t, fallbackAlbum, keepVip)).filter((x): x is OnlineItem => !!x)
}

// ------------------------------ 搜索 ------------------------------

interface SearchGroup { data?: any[], has_more?: boolean, next_cursor?: string }

const searchGroup = async (type: string, keyword: string, page: number, size: number): Promise<SearchGroup> => {
  const p = Math.max(1, page)
  const n = Math.min(Math.max(size, 1), 30)
  const url =
    `${SEARCH_BASE}/${type}?` +
    qs({ ...androidParams(), q: keyword, cursor: String((p - 1) * n), count: String(n) })
  const j = await fetchJson(url, { 'User-Agent': ANDROID_UA })
  // 2026-12-19 实测（详见文件头「L2 签名器取证结论」）：search/track 子路由被上游主动改成
  // 返回 200 + 空 body（fetchJson 抛「返回非 JSON」）；album/playlist/artist 路由活但恒
  // extra.empty_search（无 result_groups）。两者都代表「搜索数据返回能力丧失」，统一抛
  // sodaSearchUnavailable，让全源搜索标记 failed，而不是把空结果误判成「真的没搜到」。
  // 已排除签名缺失（占位签名头救不活）、参数/UA/域名问题（见文件头证据链 1-7）。
  if (j?.extra?.empty_search === 1) {
    const e = new Error('汽水搜索接口已失效（上游不再返回搜索数据），请改用其他音源') as Error & { sodaSearchUnavailable?: boolean }
    e.sodaSearchUnavailable = true
    throw e
  }
  const groups: any[] = Array.isArray(j?.result_groups) ? j.result_groups : []
  return (groups[0] ?? {}) as SearchGroup
}

/**
 * 上游不返回命中总数，只给 has_more/next_cursor；按「已取条数 + 还有下一页」估算 total，
 * 仅用于前端「加载更多」按钮的显隐（末页返回 has_more=false 时自然收敛）。
 */
const estimateTotal = (page: number, size: number, got: number, hasMore: boolean): number =>
  (page - 1) * size + got + (hasMore ? size : 0)

// ------------------------------ 搜索兜底：sug 联想通道 ------------------------------
//
// 2026-12-19 取证（详见文件头「L2 签名器取证结论」）：search/track 子路由被上游改成返回
// 200 + 空 body，search/* 整体不再返回搜索数据。但 /luna/pc/sug（联想词）免签名且仍存活，
// 返回 sugs[]：每项含 content_type（track/album/artist）+ entity（track 只带 id）。
// sug 实体很薄（无歌手/时长/封面），但 id 喂 seo_track 能补全全部元数据（2026-12-19 实测），
// 故兜底策略 = sug 取 track id → 并发 seo_track 补全 → 复用 toItem 映射（持 Cookie 时保留 VIP 曲）。
// 这样兜底结果的 OnlineItem 质量与原 search/track 一致，全源去重（mergeKey 按歌名|歌手）也能工作。

const uuidV4 = (): string =>
  crypto.randomUUID ? crypto.randomUUID() :
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
    })

/**
 * sug 联想通道：按 content_type 抽取实体 id（已去重、按 sug 顺序）。
 * track/playlist/album/artist 都走这一条；playlist 额外带回 suggestion 作标题（sug 实体薄，
 * 标题/封面要靠后续详情补全，suggestion 是 sug 里唯一可用的名称线索）。
 */
const sugEntities = async (
  keyword: string,
  contentType: 'track' | 'playlist' | 'album' | 'artist',
): Promise<{ id: string, name: string }[]> => {
  const url = `${SUG_PATH}?` + qs({ q: keyword, sug_scene: 'main', sug_search_id: uuidV4() })
  const j = await fetchJson(url, { 'User-Agent': PC_UA, Referer: 'https://www.qishui.com/' })
  const sugs: any[] = Array.isArray(j?.sugs) ? j.sugs : []
  const out: { id: string, name: string }[] = []
  const seen = new Set<string>()
  for (const s of sugs) {
    if (String(s?.content_type ?? '') !== contentType) continue
    const id = String(s?.entity?.[contentType]?.id ?? '').trim()
    if (!TRACK_ID_RE.test(id) || seen.has(id)) continue
    seen.add(id)
    out.push({ id, name: String(s?.suggestion ?? '').trim() })
  }
  return out
}

/** sug 联想通道：返回 track 实体 id 列表（已去重、按 sug 顺序）。 */
const sugTrackIds = async (keyword: string): Promise<string[]> =>
  (await sugEntities(keyword, 'track')).map((x) => x.id)

/**
 * 用 seo_track 补全 sug 给的 track id，产出与原 search/track 同质量的 OnlineItem。
 * 并发上限 8（sug 一次最多 ~10 条），单条失败不影响整体（跳过该条）。
 */
const enrichTrackIds = async (ids: string[]): Promise<OnlineItem[]> => {
  const out: OnlineItem[] = []
  const keepVip = vipGate()
  const queue = [...ids]
  const workers = Array.from({ length: Math.min(8, queue.length) }, async () => {
    for (;;) {
      const id = queue.shift()
      if (!id) return
      try {
        const seo = await seoTrack(id)
        const item = toItem(seo.seo_track.track, '', keepVip)
        if (item) out.push(item)
      } catch {
        // 单条补全失败（版权受限/接口抖动）跳过，不拖垮整批
      }
    }
  })
  await Promise.all(workers)
  return out
}

/**
 * 用 playlist/detail 补全 sug 给的 playlist id（只取首页 info，不拉曲目）。
 * 并发上限 8，单条失败跳过；标题/封面/创作者/曲数来自 playlist.detail 的 playlist 对象。
 * sug 的 suggestion 只在详情缺 title 时作兜底名称。
 */
const enrichPlaylistIds = async (
  ents: { id: string, name: string }[],
): Promise<OnlineCollection[]> => {
  const out: OnlineCollection[] = []
  const queue = [...ents]
  const workers = Array.from({ length: Math.min(8, queue.length) }, async () => {
    for (;;) {
      const ent = queue.shift()
      if (!ent) return
      try {
        const url = `${PLAYLIST_DETAIL}?` + qs({ ...pcParams(), playlist_id: ent.id, cursor: '', count: '1' })
        const j = await fetchJson(url, {
          'User-Agent': PC_UA,
          'x-luna-background-type': 'foreground',
          'x-luna-is-background-req': '0',
        }, 15_000)
        const info = j?.playlist
        if (!info?.id) continue
        out.push({
          source: 'soda',
          id: String(info.id),
          name: String(info.title || info.public_title || ent.name || '未知歌单'),
          creator: String(info.owner?.public_name || info.owner?.nickname || ''),
          trackCount: parseInt(String(info.count_tracks ?? '0'), 10) || 0,
          pic: sodaPic(info.url_cover),
        })
      } catch {
        // 单条补全失败（下架/接口抖动）跳过，不拖垮整批
      }
    }
  })
  await Promise.all(workers)
  return out
}

export const sodaSearch = async (keyword: string, page: number, size: number): Promise<OnlineSearchResult> => {
  const p = Math.max(1, page)
  const n = Math.min(Math.max(size, 1), 30)
  try {
    const g = await searchGroup('track', keyword, p, n)
    const raw: any[] = Array.isArray(g.data) ? g.data : []
    const list = mapItems(raw.map((d) => d?.entity?.track).filter(Boolean))
    return { list, total: estimateTotal(p, n, list.length, g.has_more === true), page: p, size: n }
  } catch (e) {
    // search/track 失效（空 body / empty_search）时回退 sug 联想通道。
    // sug 无分页概念，只服务第一页；翻页请求不再兜底（避免重复返回同一批）。
    if (!(e as Error & { sodaSearchUnavailable?: boolean }).sodaSearchUnavailable) throw e
    if (p > 1) throw e
    const ids = await sugTrackIds(keyword)
    const list = await enrichTrackIds(ids.slice(0, n))
    return { list, total: list.length || estimateTotal(p, n, list.length, false), page: p, size: n }
  }
}

export const sodaSearchAlbums = async (keyword: string, page: number, size: number): Promise<OnlineCollectionResult> => {
  const p = Math.max(1, page)
  const n = Math.min(Math.max(size, 1), 30)
  const g = await searchGroup('album', keyword, p, n)
  const raw: any[] = Array.isArray(g.data) ? g.data : []
  const list: OnlineCollection[] = []
  for (const d of raw) {
    const a = d?.entity?.album
    const id = String(a?.id ?? '').trim()
    if (!id) continue
    list.push({
      source: 'soda',
      id,
      name: String(a?.name ?? '未知专辑'),
      creator: artistsOf(a?.artists),
      trackCount: parseInt(String(a?.count_tracks ?? '0'), 10) || 0,
      pic: sodaPic(a?.url_cover),
    })
  }
  return { list, total: estimateTotal(p, n, list.length, g.has_more === true), page: p, size: n }
}

export const sodaSearchPlaylists = async (keyword: string, page: number, size: number): Promise<OnlineCollectionResult> => {
  const p = Math.max(1, page)
  const n = Math.min(Math.max(size, 1), 30)
  try {
    const g = await searchGroup('playlist', keyword, p, n)
    const raw: any[] = Array.isArray(g.data) ? g.data : []
    const list: OnlineCollection[] = []
    for (const d of raw) {
      const pl = d?.entity?.playlist
      const id = String(pl?.id ?? '').trim()
      if (!id) continue
      list.push({
        source: 'soda',
        id,
        name: String(pl?.title || pl?.public_title || '未知歌单'),
        creator: String(pl?.owner?.public_name || pl?.owner?.nickname || ''),
        trackCount: parseInt(String(pl?.count_tracks ?? '0'), 10) || 0,
        pic: sodaPic(pl?.url_cover),
      })
    }
    return { list, total: estimateTotal(p, n, list.length, g.has_more === true), page: p, size: n }
  } catch (e) {
    // search/playlist 失效（empty_search）时回退 sug：sug 仍返回 playlist 实体，
    // 用 playlist/detail 补全标题/封面/创作者。sug 无分页，只服务第一页。
    // 这条兜底同时救活「歌单广场」（rec-playlists 按标签调本函数，失效时整页 500）。
    if (!(e as Error & { sodaSearchUnavailable?: boolean }).sodaSearchUnavailable) throw e
    if (p > 1) throw e
    const ents = await sugEntities(keyword, 'playlist')
    const list = await enrichPlaylistIds(ents.slice(0, n))
    return { list, total: list.length || estimateTotal(p, n, list.length, false), page: p, size: n }
  }
}

export const sodaSearchArtists = async (keyword: string, page: number, size: number): Promise<OnlineCollectionResult> => {
  const p = Math.max(1, page)
  const n = Math.min(Math.max(size, 1), 30)
  const g = await searchGroup('artist', keyword, p, n)
  const raw: any[] = Array.isArray(g.data) ? g.data : []
  const list: OnlineCollection[] = []
  for (const d of raw) {
    const a = d?.entity?.artist
    const id = String(a?.id ?? '').trim()
    if (!id) continue
    list.push({
      source: 'soda',
      id,
      name: String(a?.name ?? '未知歌手'),
      creator: String(a?.user?.nickname ?? ''),
      trackCount: parseInt(String(a?.count_tracks ?? '0'), 10) || 0,
      pic: sodaPic(a?.url_avatar),
    })
  }
  return { list, total: estimateTotal(p, n, list.length, g.has_more === true), page: p, size: n }
}

// ------------------------------ 详情 ------------------------------

/** 从服务端渲染页里抠出 _ROUTER_DATA 的 JSON（按括号配对，避免正则被字符串内的花括号骗到） */
const extractRouterData = (page: string): any => {
  const marker = '_ROUTER_DATA'
  let start = page.indexOf(marker)
  if (start < 0) throw new Error('汽水页面结构已变更（未找到 _ROUTER_DATA）')
  start = page.indexOf('{', start + marker.length)
  if (start < 0) throw new Error('汽水页面结构已变更（未找到数据块）')
  let depth = 0
  let inStr = false
  let esc = false
  for (let i = start; i < page.length; i++) {
    const ch = page[i]
    if (inStr) {
      if (esc) { esc = false; continue }
      if (ch === '\\') { esc = true; continue }
      if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) {
        try {
          return JSON.parse(page.slice(start, i + 1))
        } catch {
          throw new Error('汽水页面数据解析失败')
        }
      }
    }
  }
  throw new Error('汽水页面数据不完整')
}

export const sodaAlbumDetail = async (id: string): Promise<OnlineCollectionDetail> => {
  if (!/^\d{1,24}$/.test(id)) throw new Error('汽水 albumId 非法')
  const html = await fetchText(`${ALBUM_SHARE}?album_id=${encodeURIComponent(id)}`, {
    'User-Agent': H5_UA,
    Referer: SODA_REFERER,
  }, 15_000)
  const data = extractRouterData(html)
  const albumPage = data?.loaderData?.album_page
  const info = albumPage?.albumInfo
  if (!info?.id) throw new Error('汽水：专辑不存在或已下架')
  const tracks: any[] = Array.isArray(albumPage?.trackList) ? albumPage.trackList : []
  const name = String(info.name ?? '未知专辑')
  const list = mapItems(tracks, name)
  return {
    info: {
      source: 'soda',
      id: String(info.id),
      name,
      creator: artistsOf(info.artists) || String(info.company ?? ''),
      trackCount: parseInt(String(info.count_tracks ?? '0'), 10) || list.length,
      pic: sodaPic(info.url_cover),
    },
    list,
  }
}

/** 歌单详情单页返回体较大（约 50KB/首），限制页数避免超长拉取 */
const PLAYLIST_MAX_PAGES = 8
const PLAYLIST_PAGE_SIZE = 50

export const sodaPlaylistDetail = async (id: string): Promise<OnlineCollectionDetail> => {
  if (!/^\d{1,24}$/.test(id)) throw new Error('汽水 playlistId 非法')
  const tracks: any[] = []
  let info: any = null
  let cursor = ''
  for (let page = 0; page < PLAYLIST_MAX_PAGES; page++) {
    const url =
      `${PLAYLIST_DETAIL}?` +
      qs({ ...pcParams(), playlist_id: id, cursor, count: String(PLAYLIST_PAGE_SIZE) })
    const j = await fetchJson(url, {
      'User-Agent': PC_UA,
      'x-luna-background-type': 'foreground',
      'x-luna-is-background-req': '0',
    }, 20_000)
    if (page === 0) {
      info = j?.playlist
      if (!info?.id) throw new Error('汽水：歌单不存在或已下架')
    }
    const resources: any[] = Array.isArray(j?.media_resources) ? j.media_resources : []
    for (const r of resources) {
      if (r?.type && r.type !== 'track') continue
      const t = r?.entity?.track_wrapper?.track
      if (t) tracks.push(t)
    }
    if (j?.has_more !== true) break
    const next = String(j?.next_cursor ?? '').trim()
    if (!next || next === cursor) break
    cursor = next
  }
  const list = mapItems(tracks)
  return {
    info: {
      source: 'soda',
      id: String(info.id),
      name: String(info.title || info.public_title || '未知歌单'),
      creator: String(info.owner?.public_name || info.owner?.nickname || ''),
      trackCount: parseInt(String(info.count_tracks ?? '0'), 10) || list.length,
      pic: sodaPic(info.url_cover),
    },
    list,
  }
}

// ------------------------------ 播放 / 歌词 ------------------------------

/** 免登录 seo_track 详情（含 track/歌词/播放信息入口） */
const seoTrack = async (id: string): Promise<any> => {
  if (!TRACK_ID_RE.test(id)) throw new Error('汽水 trackId 非法')
  const j = await fetchJson(
    `${SEO_TRACK}?track_id=${encodeURIComponent(id)}&device_platform=web`,
    { 'User-Agent': WEB_UA, 'X-Requested-With': 'XMLHttpRequest', cookie: '' },
    15_000,
  )
  const code = Number(j?.status_code ?? 0)
  if (code !== 0) throw new Error('汽水详情失败：' + String(j?.status_info?.status_msg ?? code))
  const track = j?.seo_track?.track
  if (!track?.id) throw new Error('汽水：曲目不存在')
  return j
}

/** 播放信息：优先取「实际时长最长」的流（试听片段时长必然明显短于全曲） */
const bestPlayInfo = (list: any[]): any | null => {
  const items = (Array.isArray(list) ? list : []).filter((it) =>
    String(it?.MainPlayUrl ?? it?.main_play_url ?? it?.BackupPlayUrl ?? it?.backup_play_url ?? '').trim())
  if (!items.length) return null
  const dur = (it: any) => Number(it?.Duration ?? it?.duration ?? 0)
  const size = (it: any) => Number(it?.Size ?? it?.size ?? 0)
  const maxDur = Math.max(...items.map(dur))
  // 全长候选（时长差 ≤5s）里取文件最大 = 最高码率档；试听片段时长明显短，天然被排除
  return items.filter((it) => dur(it) >= maxDur - 5).sort((a, b) => size(b) - size(a))[0]
}

/** L1 解析：免登录链路。失败时抛出的错误带 `sodaRetryable` 标记，表示带 Cookie 可能可解 */
const resolveL1 = async (id: string): Promise<string> => {
  const seo = await seoTrack(id)
  const track = seo.seo_track.track
  if (!isFreeFull(track?.label_info)) {
    const e = new Error('汽水：该曲仅 VIP 可听（免登录只有试听片段）') as Error & { sodaRetryable?: boolean }
    e.sodaRetryable = true
    throw e
  }
  let info = bestPlayInfo(track?.audio_info?.play_info_list)
  if (!info) {
    // track_player 实测在响应顶层（j.track_player），seo_track 内没有此字段（2026-12-19 真实 id 复测）
    const playerInfoUrl = String(seo?.track_player?.url_player_info ?? '').trim()
    if (!playerInfoUrl) throw new Error('汽水未返回可播放地址（可能版权受限）')
    const pj = await fetchJson(playerInfoUrl, { 'User-Agent': WEB_UA, Referer: SODA_REFERER }, 15_000)
    info = bestPlayInfo(pj?.Result?.Data?.PlayInfoList ?? [])
  }
  if (!info) throw new Error('汽水未返回可播放地址（可能版权受限）')
  const fullSec = Math.round((parseInt(String(track?.duration ?? '0'), 10) || 0) / 1000)
  const streamSec = Math.round(Number(info?.Duration ?? info?.duration ?? 0))
  if (fullSec > 0 && streamSec > 0 && streamSec + 5 < fullSec) {
    const e = new Error(`汽水：仅提供试听片段（${streamSec}s / 全长 ${fullSec}s）`) as Error & { sodaRetryable?: boolean }
    e.sodaRetryable = true
    throw e
  }
  const url = String(info?.MainPlayUrl ?? info?.main_play_url ?? info?.BackupPlayUrl ?? '').trim()
  if (!/^https?:\/\//.test(url)) throw new Error('汽水未返回可播放地址')
  // 带 PlayAuth 的流是 CENC 加密流：把密钥编进 URL fragment（#soda-auth=<base64>），
  // 由下载/中转层拉完整流后解密。new URL() 会自动剥离 fragment，下游 fetch 不受影响。
  // 2026-12-20 实测：web 路径（seo_track / url_player_info）的 PlayAuth 恒为空，此分支在
  // L1 不可达；加密流由 L2（track_v2 + bdms 签名）产出，见下方 resolveL2。
  const playAuth = String(info.PlayAuth ?? info.play_auth ?? '').trim()
  if (playAuth) return url + '#soda-auth=' + encodeURIComponent(playAuth)
  return url
}

// ------------------------------ L2：App 端点 track_v2（VIP 整曲） ------------------------------
//
// 2026-12-20 取证（详见 tasks/todo.md 第十六阶段）：web 端点（seo_track/url_player_info）
// 对 only_vip_playable 曲目封顶 60s 试听，整曲藏在 App 端点 POST /luna/pc/track_v2 后面，
// 服务端只认「x-helios/x-medusa 签名头 + 会员 Cookie」双要件：
//   不带签名 → HTTP 200 + 空 body；带签名 + Cookie → 整曲（5 档全时长）；带签名无 Cookie → 60s。
// 签名由内嵌 bdms.node 实时计算（soda-sign.ts），无需抓包回填。
// 加密流（含 senc）走既有 decryptSodaStream 管道解密（PlayAuth 经 #soda-auth= fragment 传递）。

const TRACK_V2_UA = 'LunaPC/3.5.1(3050100)'
/** track_v2 的 bdms 初始化 deviceId：必须固定（签名与 URL query 的 device_id 逐字节一致） */
const TRACK_V2_DEVICE_ID = '7451234567890123456'

const trackV2Params = (): Record<string, string> => ({
  aid: '386088', app_name: 'luna_pc', region: 'cn', geo_region: 'cn', os_region: 'cn',
  device_platform: 'windows', device_type: 'Windows', os_version: 'Windows 11',
  channel: 'official', version_code: '3050100', version_name: '3.5.1',
  device_id: TRACK_V2_DEVICE_ID, iid: String(Date.now() + 1), fp: TRACK_V2_DEVICE_ID,
})

/**
 * L2 签名请求：track_v2 POST（签名 + 可选 Cookie）。
 * 注意：x-ss-stub 是 body 的 MD5 大写，必须参与签名（服务端逐字节核对 body）。
 * 无签名器 / 无 Cookie 时返回 null（调用方回退 web 端点 60s 试听），不抛错。
 */
const trackV2Signed = async (id: string, cookie: string, ticketHeaders?: Record<string, string> | null): Promise<any | null> => {
  if (!ensureBdmsInit(TRACK_V2_DEVICE_ID)) return null
  const body = JSON.stringify({ track_id: id, media_type: 'track' })
  const url = `${TRACK_V2}?` + qs(trackV2Params())
  const sendHeaders: Record<string, string> = {
    'user-agent': TRACK_V2_UA,
    'content-type': 'application/json; charset=utf-8',
    accept: 'application/json',
    'x-ss-stub': crypto.createHash('md5').update(body).digest('hex').toUpperCase(),
  }
  if (cookie) sendHeaders['cookie'] = cookie
  // 第五十四轮：扫码票据（bd-ticket-guard）与 Cookie 二选一或并存进 track_v2，
  // 会员扫码登录不再依赖粘贴 Cookie 才能解锁 VIP 整曲（待会员账号真验票据通路）。
  if (ticketHeaders) Object.assign(sendHeaders, ticketHeaders)
  const sig = signTrackV2(url, sendHeaders)
  if (!sig) return null
  let text: string
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { ...sendHeaders, ...sig },
      body,
      signal: AbortSignal.timeout(15_000),
    })
    if (!resp.ok) throw new Error(`汽水 track_v2 HTTP ${resp.status}`)
    text = await resp.text()
  } catch {
    return null
  }
  // 无签名/签名不被接受时上游返回 200 + 空 body（不是 4xx），空 body 视为 L2 不可用
  if (!text.trim()) return null
  let j: any
  try { j = JSON.parse(text) } catch { return null }
  if (!j?.track_player?.url_player_info) return null
  return j
}

/**
 * L2 解析：track_v2 取整曲。返回 null = L2 不可达（无签名器 / 无 Cookie / 接口异常），
 * 由 sodaPlayUrl 回退 web 端点结果；抛错 = L2 已确认该曲无整曲流（曲目不存在/下架）。
 */
const resolveL2 = async (id: string, cookie: string, ticketHeaders?: Record<string, string> | null): Promise<string | null> => {
  const j = await trackV2Signed(id, cookie, ticketHeaders)
  if (!j) return null
  const fullSec = Math.round((parseInt(String(j?.track?.duration ?? '0'), 10) || 0) / 1000)
  const pj = await fetchJson(String(j.track_player.url_player_info), {
    'User-Agent': TRACK_V2_UA, Referer: SODA_REFERER, cookie,
  }, 15_000)
  const info = bestPlayInfo(pj?.Result?.Data?.PlayInfoList ?? [])
  if (!info) throw new Error('汽水（L2）未返回可播放地址')
  // 试听片段保护：流时长明显短于全长时 L2 没拿到整曲（如 Cookie 会员已过期），
  // 回退 web 端点结果，避免把 60s 试听当整曲落盘
  const streamSec = Math.round(Number(info?.Duration ?? info?.duration ?? 0))
  if (fullSec > 0 && streamSec > 0 && streamSec + 5 < fullSec) return null
  const url = String(info?.MainPlayUrl ?? info?.main_play_url ?? info?.BackupPlayUrl ?? '').trim()
  if (!/^https?:\/\//.test(url)) throw new Error('汽水（L2）未返回可播放地址')
  // 带 PlayAuth = CENC 加密流，密钥编入 fragment 由下载/中转层解密（new URL() 自动剥离）
  const playAuth = String(info?.PlayAuth ?? info?.play_auth ?? '').trim()
  if (playAuth) return url + '#soda-auth=' + encodeURIComponent(playAuth)
  return url
}

/**
 * 解析播放直链。
 * L1（免登录）失败且标记为「可重试」（VIP/加密流/试听片段）时，若已保存汽水 Cookie
 * 则带 Cookie 重走一遍；仍失败再试 L2（track_v2 + bdms 签名，VIP 整曲的唯一来源）；
 * 全部失败则抛出原始 L1 错误（不吞掉真正的原因）。
 */
export const sodaPlayUrl = async (id: string): Promise<string> => {
  const tier = sodaTier()
  const cookie = getSodaCookie()
  // 会员：优先 track_v2（扫码票据/Cookie + bdms 签名）拿完整版+最高音质档，失败回退免费链
  if (tier === 'vip') {
    try {
      const ticket = await sodaQrTicketHeaders('/luna/pc/track_v2').catch(() => null)
      const l2 = await resolveL2(id, cookie, ticket)
      if (l2) return l2
    } catch { /* 回退 L1 */ }
  }
  try {
    return await resolveL1(id)
  } catch (e) {
    const retryable = !!(e as Error & { sodaRetryable?: boolean }).sodaRetryable
    if (!retryable) throw e
    // VIP 曲目：非会员不播试听片段、静默跳过，无任何提示（第五十五轮）
    if (tier !== 'vip') throw new Error('汽水：该曲不可播')
    const ticket = await sodaQrTicketHeaders('/luna/pc/track_v2').catch(() => null)
    if (cookie) {
      try { return await resolveL1WithCookie(id, cookie) } catch { /* 继续 L2 */ }
    }
    try {
      const l2 = await resolveL2(id, cookie, ticket)
      if (l2) return l2
    } catch { /* 统一报错 */ }
    throw new Error('汽水会员解析失败（登录态可能已过期，请重新扫码登录）')
  }
}

/**
 * 带 Cookie 的 L1 重试：seo_track 与 url_player_info 都注入 Cookie，其余判定与 L1 一致。
 * ⚠ 默认必须做与 L1 相同的时长校验：web 端点对 VIP 曲即使带 Cookie 也只给 60s 试听
 * （2026-12-20 实测：一眼万年 web+Cookie 仍 60s，track_v2+签名+Cookie 才 258s）。
 * 若漏校验，60s 试听会被当成功返回，sodaPlayUrl 的 L2 分支永远没机会执行。
 *
 * allowPreview=true 时跳过时长校验、直接返回当前流 URL：仅供 sodaPlayUrl 在 L2 也拿不到
 * 整曲（会员到期/Cookie 失效/无签名器）时兜底，让用户至少能听 60s 试听而非整首解析失败。
 */
const resolveL1WithCookie = async (id: string, cookie: string, allowPreview = false): Promise<string> => {
  const seo = await seoTrackWithCookie(id, cookie)
  const track = seo.seo_track.track
  let info = bestPlayInfo(track?.audio_info?.play_info_list)
  if (!info) {
    // track_player 实测在响应顶层（j.track_player），seo_track 内没有此字段（2026-12-19 真实 id 复测）
    const playerInfoUrl = String(seo?.track_player?.url_player_info ?? '').trim()
    if (!playerInfoUrl) throw new Error('汽水（Cookie）未返回可播放地址')
    const pj = await fetchJson(playerInfoUrl, { 'User-Agent': WEB_UA, Referer: SODA_REFERER, cookie }, 15_000)
    info = bestPlayInfo(pj?.Result?.Data?.PlayInfoList ?? [])
  }
  if (!info) throw new Error('汽水（Cookie）未返回可播放地址')
  const fullSec = Math.round((parseInt(String(track?.duration ?? '0'), 10) || 0) / 1000)
  const streamSec = Math.round(Number(info?.Duration ?? info?.duration ?? 0))
  if (!allowPreview && fullSec > 0 && streamSec > 0 && streamSec + 5 < fullSec) {
    const e = new Error(`汽水（Cookie）：仅提供试听片段（${streamSec}s / 全长 ${fullSec}s）`) as Error & { sodaRetryable?: boolean }
    e.sodaRetryable = true
    throw e
  }
  const url = String(info?.MainPlayUrl ?? info?.main_play_url ?? info?.BackupPlayUrl ?? '').trim()
  if (!/^https?:\/\//.test(url)) throw new Error('汽水（Cookie）未返回可播放地址')
  const playAuth = String(info?.PlayAuth ?? info?.play_auth ?? '').trim()
  if (playAuth) return url + '#soda-auth=' + encodeURIComponent(playAuth)
  return url
}

const seoTrackWithCookie = async (id: string, cookie: string): Promise<any> => {
  if (!TRACK_ID_RE.test(id)) throw new Error('汽水 trackId 非法')
  const j = await fetchJson(
    `${SEO_TRACK}?track_id=${encodeURIComponent(id)}&device_platform=web`,
    { 'User-Agent': WEB_UA, 'X-Requested-With': 'XMLHttpRequest', cookie },
    15_000,
  )
  const code = Number(j?.status_code ?? 0)
  if (code !== 0) throw new Error('汽水详情失败：' + String(j?.status_info?.status_msg ?? code))
  const track = j?.seo_track?.track
  if (!track?.id) throw new Error('汽水：曲目不存在')
  return j
}

/** 汽水歌词为 [起始ms,持续ms]<词级时间>文本 的行格式，转标准 LRC 并去掉词级标记 */
const toLrc = (raw: string): string => {
  const out: string[] = []
  for (const line of raw.split('\n')) {
    const s = line.trim()
    if (!s) continue
    const m = /^\[(\d+),(\d+)\](.*)$/.exec(s)
    if (!m) continue
    const start = parseInt(m[1], 10) || 0
    const text = m[3].replace(/<[^>]*>/g, '').trim()
    if (!text) continue
    const mm = String(Math.floor(start / 60000)).padStart(2, '0')
    const ss = String(Math.floor((start % 60000) / 1000)).padStart(2, '0')
    const cs = String(Math.floor((start % 1000) / 10)).padStart(2, '0')
    out.push(`[${mm}:${ss}.${cs}]${text}`)
  }
  return out.join('\n')
}

export const sodaLyric = async (id: string): Promise<{ lyric: string; tlyric: string }> => {
  try {
    const seo = await seoTrack(id)
    const raw = String(seo?.seo_track?.lyric?.content || seo?.lyric?.content || '')
    return { lyric: raw ? toLrc(raw) : '', tlyric: '' }
  } catch {
    return { lyric: '', tlyric: '' }
  }
}

// ------------------------------ 加密流解密接入 ------------------------------
//
// resolveL2（track_v2）在 PlayAuth 非空时把密钥编进 URL fragment
// （#soda-auth=<base64>）。下载/中转层拉完整流后调用 decryptSodaStream 解密。
//
// 可达性（2026-12-20 实测）：web 路径（seo_track / url_player_info）的 PlayAuth 恒为空，
// 加密流只由 L2（track_v2 + bdms.node 签名）产出——VIP 曲整曲 5 档均带 PlayAuth（CENC 加密）。
// L1 明文流（无 PlayAuth）绝不进解密，decryptSodaStream 对空密钥原样返回。

import { decryptAudio, playAuthToKey } from './soda-crypto'

/** 从带 #soda-auth= 的直链里提取 base64 密钥；无密钥返回空串。 */
export const extractSodaAuth = (url: string): string => {
  const m = /#soda-auth=([^&]+)/.exec(url)
  return m ? decodeURIComponent(m[1]) : ''
}

/**
 * 判断一条汽水直链是否带解密密钥（供中转层决定是否走整包解密路径）。
 * 只看 fragment，不发起任何请求。
 */
export const sodaUrlNeedsDecrypt = (url: string): boolean => extractSodaAuth(url) !== ''

/**
 * 对已拉到的完整音频流做 CENC 解密。playAuth 为空时原样返回（明文流绝不进解密）。
 * 解密失败不致命：返回原始流并告警，避免一个畸形密钥把整首歌弄没。
 */
export const decryptSodaStream = (buf: Buffer, playAuth: string, onWarn?: (msg: string) => void): Buffer => {
  const auth = String(playAuth ?? '').trim()
  if (!auth) return buf
  try {
    // 先验密钥合法性（16 字节），避免畸形密钥在解析样本表后才报错
    playAuthToKey(auth)
    return decryptAudio(buf, auth)
  } catch (e) {
    onWarn?.('汽水解密失败，回退原始流：' + (e as Error).message)
    return buf
  }
}

// ------------------------------ 听歌模式（场景音乐） ------------------------------

/**
 * 汽水「听歌模式」条目。来自 /luna/pc/feed/mode 的 feed_mode_block（免登录可用）。
 * 注意：该接口只给出**模式目录**（名称/图标/场景 id/队列类型），
 * 具体场景歌流走客户端私有接口（免登录面不可达，详见 fm.ts 头注释）。
 */
export interface SodaFeedMode {
  /** 稳定标识：sub_queue_type，如 scene_mode_emo */
  key: string
  /** 展示名：如「深夜 EMO」「沉浸 0.8x」 */
  name: string
  /** 场景 id（scene_mode_id） */
  sceneId: number
  /** 模式图标 */
  pic: string | null
  /** 切换提示文案（上游原文） */
  toast?: string
}

const FEED_MODE = 'https://api.qishui.com/luna/pc/feed/mode'

/** 拉取汽水的听歌模式目录（实测 45 个场景模式；免登录、无需签名） */
export const sodaFeedModes = async (): Promise<SodaFeedMode[]> => {
  const j = await fetchJson(`${FEED_MODE}?${qs(pcParams())}`, {
    'User-Agent': PC_UA,
    'x-luna-background-type': 'foreground',
    'x-luna-is-background-req': '0',
  }, 15_000)
  const blocks: any[] = Array.isArray(j?.feed_mode_block) ? j.feed_mode_block : []
  const out: SodaFeedMode[] = []
  const seen = new Set<string>()
  for (const b of blocks) {
    const modes: any[] = Array.isArray(b?.feed_mode) ? b.feed_mode : []
    for (const m of modes) {
      const scene = m?.entity?.feed_scene_mode
      const key = String(scene?.sub_queue_type ?? '').trim()
      const name = String(m?.text ?? '').trim()
      if (!key || !name || seen.has(key)) continue
      seen.add(key)
      out.push({
        key,
        name,
        sceneId: Number(scene?.scene_mode_id ?? 0) || 0,
        pic: sodaPic(m?.url_info),
        toast: String(m?.cutover_toast ?? '').trim() || undefined,
      })
    }
  }
  return out
}

// ------------------------------ FM 三频道：discover/mix 歌单通道 ------------------------------
//
// 2026-12-20 取证（详见 tasks/todo.md 第二十阶段再补充）：
//   POST /luna/discover/mix（App 参数，免签名）是 FM「新鲜/熟悉/推荐」三频道的真数据源。
//   传 sub_queue_type 返回不同真实歌单（带 id/title/封面/count_tracks/owner）：
//     familiar → 熟悉模式（R&B女声/日语精选/爵士…，397 首累计）
//     fresh    → 新鲜模式（化妆 Vlog BGM…，325 首累计）
//     空       → 推荐频道（通用推荐歌单，「别做废柴了 一起学习吧」…）
//   块结构：inner_block[].resources[].entity.playlist。
//   注意：推荐频道在汽水 App 里是「曲目级每日推荐」（走 /luna/feed/song，需 App 签名），
//   该端点免签名面不可达（GET/POST 均 404），故推荐频道用 discover/mix 默认歌单兜底，
//   个性化由 FM「频道名+配方词」搜索建池补足（与 45 场景频道同机制）。
const DISCOVER_MIX = 'https://api.qishui.com/luna/discover/mix'

/** FM 三频道的 discover/mix 请求体（sub_queue_type 决定频道内容） */
const discoverMixBody = (subQueueType: string): Record<string, string> => {
  const body: Record<string, string> = {}
  if (subQueueType) body.sub_queue_type = subQueueType
  return body
}

/**
 * discover/mix 歌单通道：按 sub_queue_type 拉真实歌单（免签名，POST）。
 * 失效（网络/非 JSON/无块）时抛错，由 FM 层降级到搜索建池/静态目录。
 * @param subQueueType '' = 推荐频道（通用推荐歌单）；'familiar'/'fresh' = 熟悉/新鲜模式。
 */
export const sodaDiscoverMixPlaylists = async (subQueueType: string): Promise<OnlineCollection[]> => {
  const url = `${DISCOVER_MIX}?${qs(androidParams())}`
  const j = await fetchJson(url, {
    'User-Agent': ANDROID_UA,
    'Content-Type': 'application/json',
  }, 15_000, discoverMixBody(subQueueType)).catch((e) => {
    // fetchJson 对空 body 抛 sodaSearchUnavailable；这里语义是「频道数据源失效」，统一转普通错误
    throw new Error('汽水 discover/mix 不可用：' + (e as Error).message)
  })
  const blocks: any[] = Array.isArray(j?.inner_block) ? j.inner_block : []
  const out: OnlineCollection[] = []
  const seen = new Set<string>()
  for (const b of blocks) {
    const resources: any[] = Array.isArray(b?.resources) ? b.resources : []
    for (const r of resources) {
      if (r?.type && r.type !== 'playlist') continue
      const pl = r?.entity?.playlist
      const id = String(pl?.id ?? '').trim()
      if (!id || seen.has(id)) continue
      seen.add(id)
      out.push({
        source: 'soda',
        id,
        name: String(pl?.title || pl?.public_title || b?.title || '未知歌单'),
        creator: String(pl?.owner?.nickname || pl?.owner?.public_name || ''),
        trackCount: parseInt(String(pl?.count_tracks ?? '0'), 10) || 0,
        pic: sodaPic(pl?.url_cover),
      })
    }
  }
  return out
}

// ------------------------------ FM 真电台流（discover radio） ------------------------------
// 2027-01-03 登录态实测：车机开放平台票据 me/info 通，但平台无场景歌流端点
// （feed/scene、scene/list、discover/mix、radio/list 均不存在）；App 场景队列
// feed/song 仍 404。唯一真电台流 = discover 的 radio 实体 +
// POST beta-luna.douyin.com/luna/feed/radio/tracks（免登录实测 200、has_more 分页）。
// FM 频道与 radio 同名时优先走此真流，其余场景走场景歌单池。
const DISCOVER = 'https://beta-luna.douyin.com/luna/discover'
const RADIO_TRACKS = 'https://beta-luna.douyin.com/luna/feed/radio/tracks'
const appHeaders = (): Record<string, string> => ({
  'User-Agent': ANDROID_UA,
  'Content-Type': 'application/json; charset=utf-8',
  'x-luna-api-version': '2023-01-04',
  'x-luna-is-login': '0',
  'x-luna-personal-recommend-status': '1',
})

export interface SodaRadio { id: string; name: string; desc: string }

/** discover 推荐电台目录（每轮约 12 个，汽水侧轮换） */
export const sodaDiscoverRadios = async (): Promise<SodaRadio[]> => {
  const j = await fetchJson(DISCOVER, appHeaders(), 15_000, {})
  const out: SodaRadio[] = []
  const seen = new Set<string>()
  for (const blk of Array.isArray(j?.blocks) ? j.blocks : []) {
    for (const ib of Array.isArray(blk?.inner_block) ? blk.inner_block : []) {
      for (const r of Array.isArray(ib?.resources) ? ib.resources : []) {
        if (r?.type !== 'radio') continue
        const id = String(r?.resource_id ?? r?.entity?.radio?.radio_id ?? '').trim()
        const name = String(r?.style?.title ?? ib?.title ?? '').trim()
        if (!/^\d+$/.test(id) || !name || seen.has(id)) continue
        seen.add(id)
        out.push({ id, name, desc: String(r?.style?.desc ?? '') })
      }
    }
  }
  return out
}

/** radio 真电台流一页曲目（cursor 分页，has_more 续拉） */
export const sodaRadioTracks = async (
  radioId: string, count = 30, cursor = '',
): Promise<{ list: OnlineItem[]; hasMore: boolean; cursor: string }> => {
  const j = await fetchJson(RADIO_TRACKS, appHeaders(), 15_000, {
    radio_id: radioId, count: Math.min(Math.max(count, 1), 50), cursor,
  })
  if (j?.status_code && j.status_code !== 0) throw new Error('汽水电台流拒绝（' + j.status_code + '）')
  const items: any[] = Array.isArray(j?.items) ? j.items : []
  const list = mapItems(items.map((it) => it?.entity?.track_wrapper?.track ?? it?.entity?.track).filter(Boolean))
  return { list, hasMore: j?.has_more === true, cursor: String(j?.next_cursor ?? j?.cursor ?? '') }
}

// ------------------------------ FM 真场景歌流（feed/song-tab） ------------------------------
// 2027-01-03 深查（用户质疑 48 场景路径）：汽水客户端场景音乐共 45 个
// （feed/mode feed_mode_block「场景音乐」，scene_mode_id 1-48 跳号），场景歌流本体
// 不是分享歌单、也不是普通搜索路径，而是 POST /luna/pc/feed/song-tab +
// feed_preference={scene_mode_id}（新鲜/熟悉为 {preference_mode:'fresh'|'familiar'}，
// 推荐为无 preference）。此前误判「场景队列免登录不可达」是探错了路径
// （feed/song、feed/scene、feed/queue 均 404，正确路径带 -tab 后缀）。
// 实测免登录 200：每批 6 首、has_more 续拉、played_media 传已播 id 下一批零重叠，
// 各场景内容互异（助眠=脑波睡眠曲、DJ=DJ 版、沉浸0.8x=0.8x 慢放版曲目本身）。
const FEED_SONG_TAB = 'https://api.qishui.com/luna/pc/feed/song-tab'

export interface SodaSceneBatch { list: OnlineItem[]; hasMore: boolean; rawIds: string[] }

/**
 * 拉一批汽水真场景歌流。sceneId>0 = 场景模式；preference='fresh'|'familiar'；
 * 两者皆空 = 推荐流。playedIds 传已播/已入池 id，上游据此续拉不重复。
 * VIP 曲目按 sodaTier 过滤（mapItems 内 vipGate）：普通只免费全曲、会员含 VIP。
 */
export const sodaSceneTracks = async (
  sceneId: number, preference: string, playedIds: string[], batch: number,
): Promise<SodaSceneBatch> => {
  const body: Record<string, unknown> = {
    ...(sceneId > 0
      ? { feed_preference: { scene_mode_id: sceneId } }
      : preference
        ? { feed_preference: { preference_mode: preference } }
        : {}),
    played_media: playedIds.slice(-30).map((id) => ({ type: 'track', media_id: id, duration: 200, played_mills: -1 })),
    is_first_request: batch === 0,
    is_did_first_request: false,
    feed_counts: { mix_session_count: batch + 1 },
  }
  const stub = crypto.createHash('md5').update(JSON.stringify(body)).digest('hex').toUpperCase()
  const j = await fetchJson(`${FEED_SONG_TAB}?${qs(pcParams())}`, {
    'User-Agent': 'LunaPC/3.7.0(452316191)',
    'Content-Type': 'application/json; charset=utf-8',
    'X-SS-STUB': stub,
    'X-Luna-Background-Type': 'foreground',
    'X-Luna-Is-Background-Req': '0',
    'X-Luna-Is-Local-User': '0',
  }, 15_000, body)
  const items: any[] = Array.isArray(j?.items) ? j.items : []
  const tracks = items.map((it) => it?.entity?.track_wrapper?.track ?? it?.entity?.track).filter(Boolean)
  const list = mapItems(tracks)
  // rawIds 含被 VIP 过滤的曲目：续拉 played_media 必须传全部原始 id，
  // 否则上游反复推同一批 VIP 曲、免费曲永远翻不到（深夜 EMO 实测卡死）。
  const rawIds = tracks.map((t: any) => String(t?.id ?? '')).filter(Boolean)
  return { list, hasMore: j?.has_more !== false, rawIds }
}
