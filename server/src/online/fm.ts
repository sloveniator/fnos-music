// ---------------------------------------------------------------------------
// FM 电台：把汽水音乐的「听歌模式」做成可自动播放的电台频道
//
// 上游事实（实测于 2026-09-15，全部免登录、无需签名）：
//   ① 模式目录：GET /luna/pc/feed/mode → feed_mode_block → 45 个场景模式
//      （含「深夜 EMO」「沉浸 0.8x」「助眠模式」「通勤必听」「DJ模式」等）
//   ② 场景歌流：~~免登录面不可达~~（2027-01-03 第五十六轮纠正：正确路径 POST /luna/pc/feed/song-tab + feed_preference.scene_mode_id，免登录可达，见 soda.ts sodaSceneTracks）。旧结论探错路径：系统性爆破 400+ 候选路径（/luna/{pc/}{feed,mode,
//      scene,queue,...}/{track,list,v2,...}、Android 通道、H5 seo_* 通道）后，
//      只有 feed/mode、playlist/detail、search/*、h5/seo_track 四类存活；
//      feed/mode 带上 scene_mode_id / sub_queue_type 也不改变返回。
//      结论与「榜单」一致：场景队列走客户端私有接口（L2 领域），L1 不做。
//
// 频道目录仍来自汽水 feed/mode（实测 2026-12-18 仍正常，45 个场景模式）。
// 频道目录静态兜底（2026-12-20 第二十阶段）：feed/mode 只有汽水提供（kw 无 mode 通道），
// 失效时 fmChannels 回退按 RECIPES 键生成的静态频道，保证 FM 仍能开台（曲目由内容池降级酷我），
// 汽水恢复后频道缓存过期自动切回动态目录。
//
// 内容池「汽水场景歌单对接」（2027-01-02 第四十八轮，用户反馈 FM 歌曲与汽水完全不同）：
//   根源：旧建池 = 频道名关键词联想歌单（只搜频道名、按曲目数排序）+ 联想单曲，
//   拿到的是名字沾边的用户小歌单与无关单曲（如 Chill 池仅 13 首、含越南鼓），
//   且汽水探活失败时整池降级酷我——与汽水场景歌流完全两回事。
//   场景歌流本体（feed/song 等）免登录面 404、discover/mix 传 scene 类型被上游忽略
//   （2027-01-02 复测），故真对接走汽水场景歌单：discover/mix 汽水精选歌单多轮
//   拉取 + 配方词全量搜汽水歌单，按标题与场景相关性打分排序后展开；
//   删除联想单曲污染，FM 固定汽水单源、不再降级酷我（汽水不可用时明确报错）。
// 内容池「汽水优先 + 自动降级」（2026-12-18 按用户要求；2026-12-20 架构修正：FM 独立于在线源开关）：
//   FM 是独立栏目，数据源固定为汽水 + 酷我兜底，与「在线音乐源」开关无关（在线音乐走别的数据源）。
//   建池时先探活汽水搜索：可用就用汽水原声内容；失效则自动降级到酷我（kw）——
//   kw 的 search / searchPlaylists / playlistDetail 实测免登录可用、返回项自带 source='kw'，
//   前端播放链路直接兼容。探活结果缓存 30 分钟，避免每首都打一次坏接口。
//   两路内容源签名/返回类型完全一致（见下方 ContentSource），模式名 + 追加词配方不变：
//     歌单：*SearchPlaylists → *PlaylistDetail（曲目多、含真歌）
//     单曲：*Search（氛围/纯音/按场景关键词）
//   各源侧已做可用曲目映射，这里不重复判定 VIP，避免两处规则漂移。
//
// 播放链路另接落雪第三方源（user-source）：在线曲目播放时优先经落雪源解析直链，
// 绕开失效的内置源；落雪源只做 URL 解析、不做搜索，故建池仍由本文件的可搜索源负责。
//
// 「沉浸 0.8x」是播放参数型模式（汽水侧对应 0.8 倍速慢放曲目），
// 频道上带 playbackRate=0.8，由前端落到 audio.playbackRate。
// ---------------------------------------------------------------------------

import type { OnlineItem, OnlineSearchResult, OnlineCollectionResult, OnlineCollectionDetail } from './kw'
import { sodaFeedModes, sodaSearch, sodaSearchPlaylists, sodaPlaylistDetail, sodaDiscoverMixPlaylists, sodaDiscoverRadios, sodaRadioTracks, sodaSceneTracks, sodaTier, type SodaTier } from './soda'
import { currentSodaUser } from './soda-auth'

export interface FmChannel {
  /** 稳定标识：汽水 sub_queue_type（如 scene_mode_emo） */
  key: string
  /** 频道名（汽水原文，如「深夜 EMO」） */
  name: string
  sceneId: number
  pic: string | null
  /** 频道说明（前端副标题） */
  desc: string
  /** 播放速率（沉浸 0.8x 频道 = 0.8） */
  playbackRate?: number
  /** 顶部 tab 归属（对标汽水 APP）：fresh/fm/familiar；缺省 = 场景模式网格 */
  tab?: 'fresh' | 'fm' | 'familiar'
}

/** 频道配方：仅对「名字本身不足以取到好内容」的模式做关键词/说明覆盖 */
interface Recipe {
  /** 追加关键词（与频道名一起用） */
  extra: string[]
  /** 完全替换关键词表（频道名不再作为取数词，用于名字本身就是「播放参数」的模式） */
  keywords?: string[]
  desc?: string
  playbackRate?: number
}

const RECIPES: Record<string, Recipe> = {
  scene_mode_emo: { extra: ['emo 伤感', '失恋 emo 情歌'], desc: '深夜emo · 伤感/emo 曲目' },
  scene_mode_douyin_roam: { extra: ['抖音 热歌', '抖音 神曲'], desc: '抖音漫游 · 抖音热门' },
  // 「沉浸0.8x」是**播放参数**模式（汽水侧就是把当前曲目放慢到 0.8 倍速），
  // 所以内容取「正常慢歌」，速率交给前端 —— 若按频道名取数会拿到「0.8x版」慢放 remix，
  // 再叠 0.8 倍速就成了 0.64 倍双重慢放，语义错位。
  scene_mode_slow_motion: {
    extra: [],
    keywords: ['沉浸 慢歌 抒情', '深夜 抒情 慢歌'],
    desc: '沉浸0.8x · 汽水慢放版曲目',
  },
  scene_mode_bedtime: { extra: ['催眠曲', '助眠 轻音乐'], desc: '助眠 · 催眠曲/白噪音' },
  scene_mode_commute: { extra: ['通勤 歌单', '上班路上'], desc: '通勤路上 · 通勤必听' },
  scene_mode_car_mode: { extra: ['车载 音乐', '开车 歌单'], desc: '驾车 · 车载歌单' },
  scene_mode_get_up: { extra: ['起床 元气', '早晨 歌单'], desc: '起床 · 元气开启一天' },
  scene_mode_dj: { extra: ['DJ 蹦迪', '劲爆 电音'], desc: 'DJ · 劲爆串烧' },
  scene_mode_chill: { extra: ['放松 轻音乐', 'chill 放松'], desc: 'Chill · 松弛感' },
  scene_mode_focus: { extra: ['专注 学习', '自习 背景音'], desc: '专注 · 学习工作背景音' },
  scene_mode_library: { extra: ['图书馆 背景音', '自习室 轻音乐'], desc: '图书馆 · 安静背景音' },
  scene_mode_heal: { extra: ['治愈 纯音乐', '解压 放松'], desc: '治愈 · 解压放松' },
  scene_mode_sport: { extra: ['运动 健身 燃脂', '跑步 节奏'], desc: '动感健身 · 燃脂节奏' },
  scene_mode_night_time: { extra: ['夜晚 安静', '夜色 轻音乐'], desc: '夜晚 · 夜色氛围' },
  scene_mode_non_vocal: { extra: ['纯音乐 轻音乐', '无人声 背景音'], desc: '轻音乐 · 无人声' },
  scene_mode_lucky: { extra: ['好运 好运来', '喜庆 祝福'], desc: '好运 · 喜庆祝福' },
  scene_mode_lying_flat: { extra: ['躺平 放松', '解压 慢歌'], desc: '躺平 · 放松解压' },
  scene_mode_fish: { extra: ['摸鱼 歌单', '办公室 背景音'], desc: '摸鱼 · 办公室摸鱼' },
  scene_mode_bath: { extra: ['洗澡 唱歌', 'K歌 欢快'], desc: '洗澡 · 浴室欢唱' },
  scene_mode_clean_up: { extra: ['打扫 音乐', '家务 欢快'], desc: '打扫 · 家务节奏' },
  scene_mode_game: { extra: ['游戏 燃曲', '电竞 BGM'], desc: '打游戏 · 燃系 BGM' },
  scene_mode_drunk: { extra: ['小酒馆 爵士', '微醺 慵懒'], desc: '小酒馆 · 微醺慵懒' },
  scene_mode_travel: { extra: ['旅行 民谣', '公路 音乐'], desc: '旅行 · 路上民谣' },
  scene_mode_rain: { extra: ['雨天 音乐', '雨声 氛围'], desc: '雨天 · 雨天氛围' },
  scene_mode_beach: { extra: ['海边 轻音乐', '海浪 氛围'], desc: '海边 · 海浪氛围' },
  scene_mode_ktv: { extra: ['KTV 必点 合唱', 'K歌 金曲'], desc: 'KTV 必点 · 能唱的金曲' },
  scene_mode_breakup: { extra: ['失恋 情歌', '分手 伤感'], desc: '失恋必听 · 伤感情歌' },
  scene_mode_love_song: { extra: ['浪漫 情歌', '甜 情歌'], desc: '浪漫情歌 · 甜度拉满' },
  scene_mode_sweet_girl: { extra: ['甜美女声', '甜妹 歌单'], desc: '甜美女声 · 甜系女声' },
  scene_mode_rap: { extra: ['说唱 中文', 'hiphop 说唱'], desc: '说唱 · 中文说唱' },
  scene_mode_rock: { extra: ['摇滚 经典', '乐队 摇滚'], desc: '摇滚 · 经典摇滚' },
  scene_mode_folk: { extra: ['民谣 经典', '独立民谣'], desc: '民谣 · 经典民谣' },
  scene_mode_rnb: { extra: ['R&B 情歌', '节奏布鲁斯'], desc: 'R&B · 节奏布鲁斯' },
  scene_mode_electronic: { extra: ['电子 电音', 'edm 电音'], desc: '电音 · EDM' },
  scene_mode_kpop: { extra: ['K-pop 韩国', '韩流 歌单'], desc: 'K-pop · 韩流' },
  scene_mode_jpop: { extra: ['日语 动漫', 'J-pop 经典'], desc: '日语 · 日系' },
  scene_mode_english: { extra: ['欧美 经典', '英文 歌单'], desc: '欧美 · 英文经典' },
  scene_mode_cantonese: { extra: ['粤语 经典 老歌', '港乐 经典'], desc: '粤语 · 经典港乐' },
  scene_mode_chinese_style: { extra: ['国风 古风', '中国风 歌单'], desc: '国风 · 古风中国风' },
  scene_mode_nostalgic: { extra: ['怀旧 老歌 经典', '80 90 老歌'], desc: '怀旧老歌 · 时代金曲' },
  scene_mode_classic: { extra: ['古典 钢琴', '古典音乐 纯音'], desc: '古典 · 古典钢琴' },
  scene_mode_country: { extra: ['乡村 民谣 英文', 'country 音乐'], desc: '乡村 · Country' },
  scene_mode_child: { extra: ['儿歌 童谣', '儿童 歌曲'], desc: '儿歌 · 儿童歌谣' },
  scene_mode_happy: { extra: ['欢快 歌曲', '快乐 歌单'], desc: '快乐时光 · 欢快曲目' },
  scene_mode_calm: { extra: ['佛系 静心', '禅意 轻音乐'], desc: '佛系时间 · 静心' },
}

/** 频道目录缓存（汽水侧更新很慢，1 小时足够）；兜底态缩短到 10 分钟，恢复后尽快切回动态目录 */
const CHANNEL_TTL = 60 * 60 * 1000
const CHANNEL_FALLBACK_TTL = 10 * 60 * 1000
let channelCache: { list: FmChannel[]; at: number; fallback: boolean } | null = null

const genericDesc = (name: string): string => `${name} · 汽水听歌模式`

// ------------------------------ 频道目录静态兜底 ------------------------------
//
// 根因（第二十阶段）：feed/mode 只有汽水提供（kw 无任何 mode 通道），fmChannels 对它无兜底即单点——
// 汽水 feed/mode 失效时 fmChannels 抛错 → /web/api/fm/modes 返回 502 → 前端「频道拉取失败」，
// FM 整个不可用，根本走不到内容池那层「汽水优先→降级酷我」。
// 这里按 RECIPES 的键生成一份静态频道目录：汽水失效时 FM 仍能开台（曲目由内容池降级到酷我），
// 键与汽水 sub_queue_type 一致，汽水恢复后无缝切回（同一 key，内容池会重新探活选源）。
// 中文名取自 2026-12-20 实测汽水 feed/mode 真实返回（与正常态显示对齐）；表里没列到的键
// （如汽水新增的 scene_mode_douyin_roam）回退键名派生，不致空白。
const FALLBACK_NAMES: Record<string, string> = {
  scene_mode_commute: '通勤必听', scene_mode_sport: '动感健身', scene_mode_emo: '深夜 EMO',
  scene_mode_chill: 'Chill 放松', scene_mode_focus: '专注模式', scene_mode_happy: '快乐时光',
  scene_mode_dj: 'DJ模式', scene_mode_bedtime: '助眠模式', scene_mode_slow_motion: '沉浸0.8x',
  scene_mode_breakup: '失恋必听', scene_mode_calm: '佛系时间', scene_mode_love_song: '浪漫情歌',
  scene_mode_drunk: '小酒馆', scene_mode_sweet_girl: '甜美女声', scene_mode_nostalgic: '怀旧老歌',
  scene_mode_english: '欧美', scene_mode_folk: '民谣', scene_mode_rnb: 'R&B', scene_mode_rap: '说唱',
  scene_mode_heal: '治愈', scene_mode_kpop: 'K-pop', scene_mode_jpop: '日语', scene_mode_cantonese: '粤语',
  scene_mode_chinese_style: '国风', scene_mode_non_vocal: '轻音乐', scene_mode_child: '儿歌',
  scene_mode_country: '乡村', scene_mode_classic: '古典', scene_mode_rock: '摇滚', scene_mode_electronic: '电音',
  scene_mode_ktv: 'KTV必点', scene_mode_travel: '旅行', scene_mode_rain: '雨天', scene_mode_beach: '海边',
  scene_mode_night_time: '夜晚', scene_mode_bath: '洗澡', scene_mode_fish: '摸鱼', scene_mode_car_mode: '驾车',
  scene_mode_game: '打游戏', scene_mode_get_up: '起床', scene_mode_clean_up: '打扫', scene_mode_library: '图书馆',
  scene_mode_lying_flat: '躺平', scene_mode_lucky: '好运', scene_mode_douyin_roam: '抖音漫游',
 
 
}
const FALLBACK_SCENE_IDS: Record<string, number> = { scene_mode_emo: 4, scene_mode_bedtime: 8, scene_mode_dj: 7, scene_mode_sport: 2, scene_mode_douyin_roam: 9, scene_mode_bath: 41, scene_mode_chill: 3, scene_mode_happy: 5, scene_mode_electronic: 11, scene_mode_lucky: 45, scene_mode_library: 48, scene_mode_cantonese: 10, scene_mode_commute: 1, scene_mode_breakup: 13, scene_mode_lying_flat: 44, scene_mode_english: 15, scene_mode_clean_up: 47, scene_mode_chinese_style: 12, scene_mode_game: 37, scene_mode_car_mode: 33, scene_mode_focus: 6, scene_mode_rap: 24, scene_mode_slow_motion: 14, scene_mode_night_time: 40, scene_mode_heal: 21, scene_mode_non_vocal: 25, scene_mode_drunk: 18, scene_mode_ktv: 31, scene_mode_get_up: 38, scene_mode_love_song: 19, scene_mode_rock: 28, scene_mode_rnb: 23, scene_mode_calm: 20, scene_mode_nostalgic: 16, scene_mode_folk: 29, scene_mode_sweet_girl: 17, scene_mode_kpop: 22, scene_mode_jpop: 30, scene_mode_travel: 36, scene_mode_fish: 34, scene_mode_child: 26, scene_mode_rain: 35, scene_mode_beach: 39, scene_mode_country: 27, scene_mode_classic: 32 }
const FALLBACK_CHANNELS: FmChannel[] = Object.keys(RECIPES).map((key) => {
  const r = RECIPES[key]
  const name = FALLBACK_NAMES[key] || key.replace(/^scene_mode_/, '').replace(/_/g, ' ')
  return {
    key,
    name,
    sceneId: FALLBACK_SCENE_IDS[key] ?? 0,
    pic: null,
    desc: r?.desc || `${name} · 汽水频道（目录兜底）`,
    playbackRate: r?.playbackRate,
  }
})

// ------------------------------ FM 顶部三频道（对标汽水 APP） ------------------------------
//
// 2026-12-20 取证（tasks/todo.md 第二十阶段再补充）：汽水 APP FM 页顶部有三个 tab——
// 新鲜模式 / 熟悉模式 / 推荐频道。熟悉/新鲜是客户端硬编码的 sub_queue_type（familiar/fresh），
// 推荐频道无免签名曲目级端点（feed/song 需 App 签名），用 discover/mix 默认歌单兜底。
// 三频道真数据源均为 POST /luna/discover/mix（免签名，歌单级），内容池对它们优先走
// discover/mix 歌单直连（playlistDetail 展开曲目），失效再降级「频道名+配方词」搜索建池→酷我。
// 顺序对标汽水 APP 截图：新鲜模式 / 熟悉模式 / 推荐频道。
const FM_TABS: FmChannel[] = [
  { key: 'fresh', name: '新鲜模式', sceneId: 0, pic: null, desc: '新鲜模式 · 发现新曲目', tab: 'fresh' },
  { key: 'fm', name: '推荐频道', sceneId: 0, pic: null, desc: '推荐频道 · 为你精选歌单', tab: 'fm' },
  { key: 'familiar', name: '熟悉模式', sceneId: 0, pic: null, desc: '熟悉模式 · 重温经典', tab: 'familiar' },
]

/** 三频道的 discover/mix sub_queue_type 映射（fm 用空串 = 通用推荐歌单） */
const TAB_MIX_TYPE: Record<string, string> = { fresh: 'fresh', fm: '', familiar: 'familiar' }

/** 是否三频道 tab（内容池据此优先走 discover/mix 歌单直连） */
export const isFmTab = (key: string): boolean => key === 'fresh' || key === 'fm' || key === 'familiar'

/** 汽水听歌模式 → FM 频道（实时拉取，含配方合并；汽水失效时回退静态目录兜底） */
export const fmChannels = async (): Promise<FmChannel[]> => {
  if (channelCache && Date.now() - channelCache.at < (channelCache.fallback ? CHANNEL_FALLBACK_TTL : CHANNEL_TTL)) return channelCache.list
  let list: FmChannel[]
  let fallback = false
  try {
    const modes = await sodaFeedModes()
    list = modes.map((m) => {
      const r = RECIPES[m.key]
      return {
        key: m.key,
        name: m.name,
        sceneId: m.sceneId,
        pic: m.pic,
        desc: r?.desc || genericDesc(m.name),
        playbackRate: r?.playbackRate,
      }
    })
  } catch {
    // 汽水 feed/mode 失效：回退静态频道目录，保证 FM 仍能开台（曲目由内容池降级到酷我）
    fallback = true
    list = FALLBACK_CHANNELS
  }
  if (!list.length) { fallback = true; list = FALLBACK_CHANNELS }
  // 2026-12-20 主人拍板：FM 页不再显示顶部三频道卡（新鲜/熟悉/推荐）与「场景模式」标题，
  // 只保留场景频道网格；但三频道本身保留为隐藏频道（isFmTab 仍识别、fm/next 仍可开台），
  // 兼容历史 gusi-fm-key 指向它们时的自动播放恢复。
  const scenes = new Map<string, FmChannel>()
  for (const channel of [...list, ...FALLBACK_CHANNELS]) {
    if (!isFmTab(channel.key) && !scenes.has(channel.key)) scenes.set(channel.key, channel)
  }
  list = [...FM_TABS, ...Array.from(scenes.values())] // 第五十六轮：频道=汽水真场景 45 个（删自拟 gusi 四频道、补抖音漫游），不再 slice 凑数
  // 兜底目录用短 TTL 缓存：汽水恢复后 10 分钟内自动切回动态目录，避免失效期反复打坏接口
  channelCache = { list, at: Date.now(), fallback }
  return list
}

/** 清频道目录缓存（测试隔离 / 运维强制刷新用；下次 fmChannels 重新拉汽水或走兜底） */
export const fmClearChannelCache = (): void => {
  channelCache = null
}

export const fmChannel = async (key: string): Promise<FmChannel | null> => {
  const list = await fmChannels()
  return list.find((c) => c.key === key) ?? null
}

// ------------------------------ 内容源（汽水优先 + 自动降级） ------------------------------
interface ContentSource {
  id: 'soda'
  search: (kw: string, page: number, size: number) => Promise<OnlineSearchResult>
  searchPlaylists: (kw: string, page: number, size: number) => Promise<OnlineCollectionResult>
  playlistDetail: (id: string) => Promise<OnlineCollectionDetail>
}

const SOURCE_SODA: ContentSource = {
  id: 'soda',
  search: sodaSearch,
  searchPlaylists: sodaSearchPlaylists,
  playlistDetail: sodaPlaylistDetail,
}

/**
 * FM 内容源（2026-12-20 架构修正：FM 彻底独立于在线音乐源开关）。
 * 用户澄清：FM 是独立栏目，数据源固定为汽水 + 酷我兜底，与「在线音乐源」开关无关
 * （在线音乐走别的数据源，只对接 FM 的才是汽水）。故 FM 不再读 getSettings().onlineSources，
 * 源栈恒定：汽水优先（探活 ok 才用，失效自动降级），酷我恒为兜底。
 * 探活结果缓存 SOURCE_PROBE_TTL，避免上游失效时每次建池都打坏接口；汽水恢复后自动切回。
 */
const SOURCE_PROBE_TTL = 30 * 60 * 1000
/** 探活失败态短 TTL：单次抖动不再被放大成半小时降级酷我，3 分钟内自动重探恢复 */
const SOURCE_PROBE_FAIL_TTL = 3 * 60 * 1000
const SOURCE_PROBE_RETRIES = 3
const SOURCE_PROBE_RETRY_GAP = 200
let sourceProbe = { at: 0, ok: false }

/** 清汽水探活缓存（测试隔离 / 运维强制重探活用；下次 contentSources 重新探活汽水搜索） */
export const fmClearSourceProbe = (): void => {
  sourceProbe = { at: 0, ok: false }
}

/** FM 固定源栈标识（汽水优先 + 酷我兜底），不再受 onlineSources 开关影响 */
export const fmEnabledSources = (): 'soda'[] => [SOURCE_SODA.id]

const contentSources = async (): Promise<ContentSource[]> => {
  // 第四十八轮：FM 固定汽水单源。旧探活失败整池降级酷我正是「与汽水完全不同」的主因之一，
  // 现不再降级——汽水不可用时建池为空、fmNext 明确报错，不拿酷我冒充汽水场景。
  return [SOURCE_SODA]
}

// ------------------------------ 内容池 ------------------------------

interface Pool {
  ch: FmChannel
  items: OnlineItem[]
  ids: Set<string>
  /** 候选歌单队列（首轮 search/playlist 结果，按曲目数降序） */
  playlists: string[]
  /** 歌单候选是否已拉取（拉过一次就不再重复，失败也不重试，避免上游打转） */
  plSearched: boolean
  plCursor: number
  /** 关键词游标 */
  kwCursor: number
  /** 本轮建池使用的内容源（汽水优先，失效降级酷我；池生命周期内固定不切换） */
  src: ContentSource
  /** 三频道 tab：discover/mix 歌单候选队列（独立于搜索候选 playlists） */
  mixPlaylists: string[]
  /** discover/mix 候选是否已拉取（拉过一次不再重复，失败也不重试） */
  mixSearched: boolean
  mixCursor: number
  /** 同名汽水 radio 真电台流（第五十一轮）：radioId 空=未匹配/未查 */
  radioId: string
  radioSearched: boolean
  /** 真场景歌流批次游标（第五十六轮 feed/song-tab） */
  sceneBatches: number
  sceneDone: boolean
  /** 场景流已见原始 id（含 VIP 被滤曲，续拉防重复推批） */
  sceneSeen: string[]
  building: boolean
  at: number
}

const pools = new Map<string, Pool>()
const POOL_TTL = 30 * 60 * 1000
const POOL_MAX = 400

/** 清全部内容池缓存（测试隔离 / 运维强制刷新用；下次 fmNext 重新建池，
 *  用于 discover/mix 或内容源恢复后立即重建，而不必等 30 分钟池 TTL） */
export const fmClearPoolCache = (): void => {
  pools.clear()
}
/** 首轮建池至少攒够这么多才返回（不足则继续 expand） */
const POOL_TARGET = 60
/** 首轮建池并行拉取量（一次网络往返就把池子攒起来）；后续扩池降为 2/1 档 */
const PL_FIRST = 4
const KW_FIRST = 2
const PL_MORE = 2
const KW_MORE = 1

const keywordsOf = (ch: FmChannel): string[] => {
  const r = RECIPES[ch.key]
  const base = ch.name.replace(/\s+/g, ' ').trim()
  const list = r?.keywords?.length ? [...r.keywords] : [base, ...(r?.extra ?? [])]
  const seen = new Set<string>()
  return list.filter((k) => {
    const k2 = k.trim()
    if (!k2 || seen.has(k2)) return false
    seen.add(k2)
    return true
  })
}

const addItems = (p: Pool, items: OnlineItem[]): number => {
  let n = 0
  for (const it of items) {
    if ((it as any)?.source !== 'soda') continue // 第五十三轮：FM 池只收汽水曲目，非 soda 一律拦截
    if (p.items.length >= POOL_MAX) break
    const id = String(it?.id ?? '')
    if (!id || p.ids.has(id)) continue
    p.ids.add(id)
    p.items.push(it)
    n++
  }
  return n
}

/**
 * 拉取一轮内容。三频道（fresh/fm/familiar）的 discover/mix 歌单是**真数据源**，
 * 必须优先于搜索建池消费——否则搜索歌单/单曲每轮加得多（~180/轮），6 轮内把 POOL_MAX 攒满，
 * mix 曲目（每轮仅 PL_FIRST 个歌单）没消费完就被截断，池子会被 kw 搜索曲目挤占、soda 曲目进不来
 * （2026-12-20 实测：familiar 池 400 全 kw、0 soda）。
 * 故三频道在 mix 候选未消费完前**只拉 mix 歌单曲目**；mix 耗尽/失效后才补搜索建池兜底。
 */
const expand = async (p: Pool): Promise<number> => {
  const ch = p.ch
  const kws = keywordsOf(ch)
  const first = !p.plSearched
  const tasks: Promise<OnlineItem[]>[] = []

  const src = p.src
  const isTab = isFmTab(ch.key)
  // mix 候选是否还有未消费的歌单（首轮 mixSearched=false 时先拉候选，本轮无曲目可消费）
  const mixPending = isTab && p.mixCursor < p.mixPlaylists.length

  // ⓪ 真场景歌流优先（第五十六轮）：POST pc/feed/song-tab + scene_mode_id，
  //    这是汽水客户端 45 场景的本体路径（非分享歌单、非关键词搜歌单）。
  //    每批 6 首、played_media 续拉零重叠；一次 expand 连拉 4 批攒池。
  //    场景流枯竭/失效才落回下方 radio/场景歌单池兜底。
  if (!p.sceneDone && (ch.sceneId > 0 || isTab)) {
    let added = 0
    try {
      // VIP 密度高的场景（深夜 EMO）一批 6 首可能全被过滤，连拉到攒够 10 首或 10 批为止
      for (let i = 0; i < 10 && added < 10; i++) {
        const pref = isTab && ch.key !== 'fm' ? ch.key : ''
        const page = await sodaSceneTracks(ch.sceneId, pref, p.sceneSeen, p.sceneBatches)
        p.sceneSeen.push(...page.rawIds)
        p.sceneBatches++
        added += addItems(p, page.list)
        if (!page.hasMore || !page.rawIds.length) { p.sceneDone = true; break }
      }
    } catch { p.sceneDone = true }
    // 场景流只要出过曲就绝不混配方歌单池（真场景纯度）；全程零曲才落兜底
    if (added > 0 || p.items.length > 0) return added
    p.sceneDone = true
  }

  // ⓪ 三频道：discover/mix 歌单候选（只在首轮拉一次；这是三频道的真数据源）
  if (isTab && !p.mixSearched) {
    p.mixSearched = true
    tasks.push(
      sodaDiscoverMixPlaylists(TAB_MIX_TYPE[ch.key] ?? '')
        .then((list) => {
          p.mixPlaylists = list.filter((x) => Number(x.trackCount) > 0).map((x) => String(x.id))
          return [] as OnlineItem[]
        })
        .catch(() => [] as OnlineItem[]),
    )
  }

  // 三频道且 mix 候选还有货：本轮只消费 mix 歌单曲目，不并行搜索建池（mix 优先，防 kw 挤占）
  if (isTab && mixPending) {
    const mixN = p.mixCursor === 0 ? PL_FIRST : PL_MORE
    const mixBatch = p.mixPlaylists.slice(p.mixCursor, p.mixCursor + mixN)
    p.mixCursor += mixBatch.length
    for (const pid of mixBatch) {
      // mix 歌单 id 是汽水格式（19 位数字），固定用 sodaPlaylistDetail 展开——
      // 不受 onlineSources 是否含 soda 限制（用户决策 2026-12-20：discover/mix 独立于源开关）。
      tasks.push(
        sodaPlaylistDetail(pid)
          .then((d) => d.list)
          .catch(() => [] as OnlineItem[]),
      )
    }
    if (tasks.length) {
      const got = await Promise.all(tasks)
      let n = 0
      for (const arr of got) n += addItems(p, arr)
      return n
    }
  }

  // ⓪½ 同名 radio 真电台流优先（第五十一轮登录态实测：平台无场景歌流端点，
  // discover radio + feed/radio/tracks 是唯一真电台流；频道名与 radio 名互含即匹配）
  if (!isTab && !p.radioSearched) {
    p.radioSearched = true
    try {
      const norm = (s: string) => s.replace(/[\s·・\-—_]/g, '').toLowerCase()
      const cn = norm(ch.name)
      const radios = await sodaDiscoverRadios()
      const hit = radios.find((r) => { const rn = norm(r.name); return rn && (rn === cn || rn.includes(cn) || cn.includes(rn)) })
      if (hit) p.radioId = hit.id
    } catch { /* radio 目录失效走场景歌单池 */ }
  }
  if (p.radioId) {
    try {
      const page = await sodaRadioTracks(p.radioId, 30)
      const n = addItems(p, page.list)
      if (n > 0) return n
      p.radioId = '' // 真流枯竭/重复，落回场景歌单池
    } catch { p.radioId = '' }
  }

  // ① 场景歌单候选（第四十八轮汽水场景歌单对接）：discover/mix 汽水精选歌单多轮拉取
  //    + 配方词全量搜汽水歌单，按标题与场景相关性打分排序。旧版只搜频道名、按曲目数
  //    排序，拿到名字沾边的用户小歌单，与汽水场景内容无关。
  if (!p.plSearched) {
    p.plSearched = true
    tasks.push(
      (async (): Promise<OnlineItem[]> => {
        const tokens = Array.from(new Set(kws.flatMap((k) => k.split(/[\s/·]+/)).map((x) => x.trim().toLowerCase()).filter((x) => x.length >= 2)))
        const scoreOf = (name: string, trackCount: number, curated: boolean): number => {
          const title = name.toLowerCase()
          let s = 0
          for (const kw of kws) if (title.includes(kw.toLowerCase())) s += 6
          for (const tok of tokens) if (title.includes(tok)) s += 3
          if (s > 0 && curated) s += 2
          s += Math.min(3, Math.log10(Math.max(1, trackCount)))
          if (trackCount < 5) s -= 4
          return s
        }
        const cand = new Map<string, { id: string; score: number }>()
        const addCand = (list: { id: string; name: string; trackCount: number }[], curated: boolean) => {
          for (const x of list) {
            const id = String(x.id)
            if (!id || Number(x.trackCount) <= 0) continue
            const score = scoreOf(String(x.name ?? ''), Number(x.trackCount), curated)
            const prev = cand.get(id)
            if (!prev || score > prev.score) cand.set(id, { id, score })
          }
        }
        const jobs: Promise<void>[] = []
        // 汽水精选歌单（discover/mix 每轮随机一批，多轮攒候选池再按场景相关性筛）
        for (let i = 0; i < 3; i++) {
          jobs.push(sodaDiscoverMixPlaylists('').then((list) => addCand(list, true)).catch(() => undefined))
        }
        // 配方词全量搜汽水歌单（频道名 + 场景追加词，不再只搜频道名）
        for (const kw of kws) {
          jobs.push(src.searchPlaylists(kw, 1, 10).then((r) => addCand(r.list, false)).catch(() => undefined))
        }
        await Promise.all(jobs)
        const ranked = Array.from(cand.values()).sort((a, b) => b.score - a.score)
        const relevant = ranked.filter((x) => x.score > 0)
        p.playlists = (relevant.length ? relevant : ranked).map((x) => x.id)
        return []
      })(),
    )
  }

  // ② 歌单曲目：按游标消费候选歌单（第一批多拿几个，一轮把池子攒够）
  const plN = p.plCursor === 0 ? PL_FIRST : PL_MORE
  const plBatch = p.playlists.slice(p.plCursor, p.plCursor + plN)
  p.plCursor += plBatch.length
  for (const pid of plBatch) {
    tasks.push(
      src.playlistDetail(pid)
        .then((d) => d.list)
        .catch(() => [] as OnlineItem[]),
    )
  }

  // ③ 联想单曲已删除（第四十八轮）：关键词联想单曲与场景无关（如 Chill 池混入越南鼓），
  //    场景池只由汽水场景歌单展开，保证来源与场景对应。

  if (!tasks.length) return 0
  const got = await Promise.all(tasks)
  let n = 0
  for (const arr of got) n += addItems(p, arr)
  return n
}

const canExpand = (p: Pool): boolean =>
  p.items.length < POOL_MAX &&
  (!p.sceneDone || !p.radioSearched || !!p.radioId || !p.plSearched || p.plCursor < p.playlists.length || p.kwCursor < keywordsOf(p.ch).length ||
    (isFmTab(p.ch.key) && (!p.mixSearched || p.mixCursor < p.mixPlaylists.length)))

/** 建池 / 复用缓存；返回可用池 */
// 第五十二轮：内容池按本站账号分键——建池时 VIP 曲目可见性随各自汽水登录态，
// 不能让 A 的会员池被 B（未登录汽水）共享；无账号上下文走 guest 免登录池。
// 第五十四轮：池键含汽水等级——普通池过滤 VIP、会员池保留 VIP，升/降级自动换池不串味
const poolKey = (key: string, source: ContentSource['id']) => `${currentSodaUser() || 'guest'}:${sodaTier()}:${key}:${source}`
const ensurePool = async (ch: FmChannel, want: number, src: ContentSource): Promise<Pool> => {
  const target = ch.sceneId > 0 || isFmTab(ch.key) ? 12 : Math.max(want, POOL_TARGET) // 场景流每批6首约1.2s，首开攒12首即播、续播再扩池
  const key = poolKey(ch.key, src.id)
  const cur = pools.get(key)
  let p: Pool
  if (cur && Date.now() - cur.at < POOL_TTL) {
    p = cur
  } else {
    p = { ch, items: [], ids: new Set(), playlists: [], plSearched: false, plCursor: 0, kwCursor: 0, mixPlaylists: [], mixSearched: false, mixCursor: 0, radioId: '', radioSearched: false, sceneBatches: 0, sceneDone: false, sceneSeen: [], src, building: false, at: Date.now() }
    pools.set(key, p)
  }
  if (p.items.length >= target) return p
  // 串行建池：多个并发请求同频道时，后来者等前一个建完（避免重复打上游）
  while (p.building) await new Promise((r) => setTimeout(r, 120))
  if (p.items.length >= target) return p
  p.building = true
  try {
    let guard = 0
    while (p.items.length < target && guard++ < 6 && canExpand(p)) {
      const n = await expand(p)
      if (!n && !canExpand(p)) break
    }
    p.at = Date.now()
  } finally {
    p.building = false
  }
  return p
}

/** 洗牌后取前 n（FM 语义：顺序随机，但不重复当前会话已播） */
const pick = <T>(arr: T[], n: number): T[] => {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const t = a[i]; a[i] = a[j]; a[j] = t
  }
  return a.slice(0, n)
}

export interface FmNextResult {
  key: string
  name: string
  desc: string
  playbackRate: number
  list: OnlineItem[]
  /** 池内可播总量（前端可展示「池 N 首」） */
  poolSize: number
  /** true = 池已跑完一圈，本次忽略 exclude 重开（FM 不停播） */
  reset: boolean
  /** 汽水等级：guest/free 只免费全曲，vip 含 VIP 曲（第五十四轮） */
  tier: SodaTier
}

/**
 * 取下一批频道曲目。
 * @param exclude 已播放过的曲目 id（前端记住的）；排除后不足 limit 时继续扩池，
 *                池子跑完一圈（exclude 覆盖全池）则忽略 exclude 重开并回 reset=true。
 */
export const fmNext = async (key: string, exclude: string[], limit: number): Promise<FmNextResult> => {
  const ch = await fmChannel(key)
  if (!ch) throw new Error('未知的 FM 频道：' + key)
  const lim = Math.min(Math.max(limit, 1), 50)
  const ex = new Set((Array.isArray(exclude) ? exclude : []).map((x) => String(x)))

  // FM 源栈固定（汽水优先→酷我兜底），不再受在线音乐源开关影响（2026-12-20 架构修正）
  let p: Pool | undefined
  for (const src of await contentSources()) {
    const candidate = await ensurePool(ch, lim + ex.size, src)
    if (candidate.items.length) { p = candidate; break }
  }
  if (!p) throw new Error('FM 内容源暂未提供曲目，请稍后重试')
  let fresh = p.items.filter((i) => !ex.has(String(i.id)))
  let guard = 0
  while (fresh.length < Math.min(lim, 12) && guard++ < 3 && canExpand(p)) { // 场景流慢批：够12首先播，续播再扩
    const n = await expand(p)
    if (!n) break
    fresh = p.items.filter((i) => !ex.has(String(i.id)))
  }

  let reset = false
  let list = pick(fresh, lim)
  if (!list.length && p.items.length) {
    // 全池都被 exclude（听很久了）→ 重开一圈，保证电台永不停
    reset = true
    list = pick(p.items, lim)
  }
  return {
    key: ch.key,
    name: ch.name,
    desc: ch.desc,
    playbackRate: ch.playbackRate ?? 1,
    list,
    poolSize: p.items.length,
    reset,
    tier: sodaTier(),
  }
}

/** 已建好的池子里该频道可播总量（0 = 尚未建池） */
export const fmPoolSize = (key: string): number => Math.max(0, ...fmEnabledSources().map(src => pools.get(poolKey(key, src))?.items.length ?? 0))
