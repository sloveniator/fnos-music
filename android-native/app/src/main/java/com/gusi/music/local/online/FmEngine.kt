package com.gusi.music.local.online

import org.json.JSONObject
import java.net.URLEncoder

/**
 * 在线 FM：频道目录与曲池算法对齐 server/src/online/fm.ts。
 * 汽水 feed/mode 提供 45+ 场景模式目录，兜底态短 TTL 便于恢复后切回；
 * 内容源汽水优先 + 酷我兜底：判活成功缓存 30 分钟、失败短缓存 3 分钟并重试 3 次，
 * 一次网络抖动不再被放大成长期降级，汽水恢复后下次建池即切回，不被旧池锁死。
 * 「沉浸0.8x」频道带 playbackRate=0.8，由播放器落到 MediaPlayer。
 */
object FmEngine {

    data class Channel(
        val key: String,
        val name: String,
        val desc: String = "",
        val rate: Float = 1f,
        val tab: String = "",
    )

    /** 三大核心模式始终置顶，顺序：熟悉 → 新鲜 → 推荐。 */
    val FM_TABS = listOf(
        Channel("familiar", "熟悉模式", "熟悉模式 · 重温经典", tab = "familiar"),
        Channel("fresh", "新鲜模式", "新鲜模式 · 发现新曲目", tab = "fresh"),
        Channel("fm", "推荐频道", "推荐频道 · 为你精选歌单", tab = "fm"),
    )

    data class Recipe(val extra: List<String> = emptyList(), val keywords: List<String>? = null, val desc: String = "", val rate: Float = 1f)

    val RECIPES: Map<String, Recipe> = mapOf(
        "scene_mode_emo" to Recipe(listOf("emo 伤感", "失恋 emo 情歌"), desc = "深夜emo · 伤感/emo 曲目"),
        "scene_mode_slow_motion" to Recipe(keywords = listOf("沉浸 慢歌 抒情", "深夜 抒情 慢歌"), desc = "沉浸慢放 · 正常曲目 0.8 倍速播放", rate = 0.8f),
        "scene_mode_bedtime" to Recipe(listOf("催眠曲", "助眠 轻音乐"), desc = "助眠 · 催眠曲/白噪音"),
        "scene_mode_commute" to Recipe(listOf("通勤 歌单", "上班路上"), desc = "通勤路上 · 通勤必听"),
        "scene_mode_car_mode" to Recipe(listOf("车载 音乐", "开车 歌单"), desc = "驾车 · 车载歌单"),
        "scene_mode_get_up" to Recipe(listOf("起床 元气", "早晨 歌单"), desc = "起床 · 元气开启一天"),
        "scene_mode_dj" to Recipe(listOf("DJ 蹦迪", "劲爆 电音"), desc = "DJ · 劲爆串烧"),
        "scene_mode_chill" to Recipe(listOf("放松 轻音乐", "chill 放松"), desc = "Chill · 松弛感"),
        "scene_mode_focus" to Recipe(listOf("专注 学习", "自习 背景音"), desc = "专注 · 学习工作背景音"),
        "scene_mode_library" to Recipe(listOf("图书馆 背景音", "自习室 轻音乐"), desc = "图书馆 · 安静背景音"),
        "scene_mode_heal" to Recipe(listOf("治愈 纯音乐", "解压 放松"), desc = "治愈 · 解压放松"),
        "scene_mode_sport" to Recipe(listOf("运动 健身 燃脂", "跑步 节奏"), desc = "动感健身 · 燃脂节奏"),
        "scene_mode_night_time" to Recipe(listOf("夜晚 安静", "夜色 轻音乐"), desc = "夜晚 · 夜色氛围"),
        "scene_mode_non_vocal" to Recipe(listOf("纯音乐 轻音乐", "无人声 背景音"), desc = "轻音乐 · 无人声"),
        "scene_mode_lucky" to Recipe(listOf("好运 好运来", "喜庆 祝福"), desc = "好运 · 喜庆祝福"),
        "scene_mode_lying_flat" to Recipe(listOf("躺平 放松", "解压 慢歌"), desc = "躺平 · 放松解压"),
        "scene_mode_fish" to Recipe(listOf("摸鱼 歌单", "办公室 背景音"), desc = "摸鱼 · 办公室摸鱼"),
        "scene_mode_bath" to Recipe(listOf("洗澡 唱歌", "K歌 欢快"), desc = "洗澡 · 浴室欢唱"),
        "scene_mode_clean_up" to Recipe(listOf("打扫 音乐", "家务 欢快"), desc = "打扫 · 家务节奏"),
        "scene_mode_game" to Recipe(listOf("游戏 燃曲", "电竞 BGM"), desc = "打游戏 · 燃系 BGM"),
        "scene_mode_drunk" to Recipe(listOf("小酒馆 爵士", "微醺 慵懒"), desc = "小酒馆 · 微醺慵懒"),
        "scene_mode_travel" to Recipe(listOf("旅行 民谣", "公路 音乐"), desc = "旅行 · 路上民谣"),
        "scene_mode_rain" to Recipe(listOf("雨天 音乐", "雨声 氛围"), desc = "雨天 · 雨天氛围"),
        "scene_mode_beach" to Recipe(listOf("海边 轻音乐", "海浪 氛围"), desc = "海边 · 海浪氛围"),
        "scene_mode_ktv" to Recipe(listOf("KTV 必点 合唱", "K歌 金曲"), desc = "KTV 必点 · 能唱的金曲"),
        "scene_mode_breakup" to Recipe(listOf("失恋 情歌", "分手 伤感"), desc = "失恋必听 · 伤感情歌"),
        "scene_mode_love_song" to Recipe(listOf("浪漫 情歌", "甜 情歌"), desc = "浪漫情歌 · 甜度拉满"),
        "scene_mode_sweet_girl" to Recipe(listOf("甜美女声", "甜妹 歌单"), desc = "甜美女声 · 甜系女声"),
        "scene_mode_rap" to Recipe(listOf("说唱 中文", "hiphop 说唱"), desc = "说唱 · 中文说唱"),
        "scene_mode_rock" to Recipe(listOf("摇滚 经典", "乐队 摇滚"), desc = "摇滚 · 经典摇滚"),
        "scene_mode_folk" to Recipe(listOf("民谣 经典", "独立民谣"), desc = "民谣 · 经典民谣"),
        "scene_mode_rnb" to Recipe(listOf("R&B 情歌", "节奏布鲁斯"), desc = "R&B · 节奏布鲁斯"),
        "scene_mode_electronic" to Recipe(listOf("电子 电音", "edm 电音"), desc = "电音 · EDM"),
        "scene_mode_kpop" to Recipe(listOf("K-pop 韩国", "韩流 歌单"), desc = "K-pop · 韩流"),
        "scene_mode_jpop" to Recipe(listOf("日语 动漫", "J-pop 经典"), desc = "日语 · 日系"),
        "scene_mode_english" to Recipe(listOf("欧美 经典", "英文 歌单"), desc = "欧美 · 英文经典"),
        "scene_mode_cantonese" to Recipe(listOf("粤语 经典 老歌", "港乐 经典"), desc = "粤语 · 经典港乐"),
        "scene_mode_chinese_style" to Recipe(listOf("国风 古风", "中国风 歌单"), desc = "国风 · 古风中国风"),
        "scene_mode_nostalgic" to Recipe(listOf("怀旧 老歌 经典", "80 90 老歌"), desc = "怀旧老歌 · 时代金曲"),
        "scene_mode_classic" to Recipe(listOf("古典 钢琴", "古典音乐 纯音"), desc = "古典 · 古典钢琴"),
        "scene_mode_country" to Recipe(listOf("乡村 民谣 英文", "country 音乐"), desc = "乡村 · Country"),
        "scene_mode_child" to Recipe(listOf("儿歌 童谣", "儿童 歌曲"), desc = "儿歌 · 儿童歌谣"),
        "scene_mode_happy" to Recipe(listOf("欢快 歌曲", "快乐 歌单"), desc = "快乐时光 · 欢快曲目"),
        "scene_mode_calm" to Recipe(listOf("佛系 静心", "禅意 轻音乐"), desc = "佛系时间 · 静心"),
        "scene_mode_gusi_jazz" to Recipe(listOf("爵士 钢琴", "爵士 三重奏"), desc = "爵士午后 · 轻松摇摆"),
        "scene_mode_gusi_cafe" to Recipe(listOf("咖啡馆 歌单", "咖啡馆 轻音乐"), desc = "咖啡时光 · 轻柔背景音乐"),
        "scene_mode_gusi_cinema" to Recipe(listOf("电影原声 配乐", "电影 纯音乐"), desc = "电影配乐 · 原声精选"),
        "scene_mode_gusi_walk" to Recipe(listOf("散步 歌单", "散步 轻快"), desc = "散步听歌 · 轻快旋律"),
    )

    private val FALLBACK_NAMES = mapOf(
        "scene_mode_commute" to "通勤必听", "scene_mode_sport" to "动感健身", "scene_mode_emo" to "深夜 EMO",
        "scene_mode_chill" to "Chill 放松", "scene_mode_focus" to "专注模式", "scene_mode_happy" to "快乐时光",
        "scene_mode_dj" to "DJ模式", "scene_mode_bedtime" to "助眠模式", "scene_mode_slow_motion" to "沉浸0.8x",
        "scene_mode_breakup" to "失恋必听", "scene_mode_calm" to "佛系时间", "scene_mode_love_song" to "浪漫情歌",
        "scene_mode_drunk" to "小酒馆", "scene_mode_sweet_girl" to "甜美女声", "scene_mode_nostalgic" to "怀旧老歌",
        "scene_mode_english" to "欧美", "scene_mode_folk" to "民谣", "scene_mode_rnb" to "R&B", "scene_mode_rap" to "说唱",
        "scene_mode_heal" to "治愈", "scene_mode_kpop" to "K-pop", "scene_mode_jpop" to "日语", "scene_mode_cantonese" to "粤语",
        "scene_mode_chinese_style" to "国风", "scene_mode_non_vocal" to "轻音乐", "scene_mode_child" to "儿歌",
        "scene_mode_country" to "乡村", "scene_mode_classic" to "古典", "scene_mode_rock" to "摇滚",
        "scene_mode_electronic" to "电音", "scene_mode_ktv" to "KTV必点", "scene_mode_travel" to "旅行",
        "scene_mode_rain" to "雨天", "scene_mode_beach" to "海边", "scene_mode_night_time" to "夜晚",
        "scene_mode_bath" to "洗澡", "scene_mode_fish" to "摸鱼", "scene_mode_car_mode" to "驾车",
        "scene_mode_game" to "打游戏", "scene_mode_get_up" to "起床", "scene_mode_clean_up" to "打扫",
        "scene_mode_library" to "图书馆", "scene_mode_lying_flat" to "躺平", "scene_mode_lucky" to "好运",
        "scene_mode_gusi_jazz" to "爵士午后", "scene_mode_gusi_cafe" to "咖啡时光",
        "scene_mode_gusi_cinema" to "电影配乐", "scene_mode_gusi_walk" to "散步听歌",
    )

    val FALLBACK_CHANNELS: List<Channel> = RECIPES.keys.map { key ->
        val r = RECIPES[key]
        val name = FALLBACK_NAMES[key] ?: key.removePrefix("scene_mode_").replace('_', ' ')
        Channel(key, name, r?.desc ?: "$name · 汽水频道（目录兜底）", r?.rate ?: 1f)
    }

    private const val FEED_MODE = "https://api.qishui.com/luna/pc/feed/mode"
    private const val CHANNEL_TTL = 60 * 60_000L
    private const val CHANNEL_FALLBACK_TTL = 10 * 60_000L
    private const val SOURCE_PROBE_OK_TTL = 30 * 60_000L
    private const val SOURCE_PROBE_FAIL_TTL = 3 * 60_000L
    private const val SOURCE_PROBE_RETRIES = 3
    private const val SOURCE_PROBE_RETRY_GAP = 200L

    data class ChannelCache(val list: List<Channel>, val at: Long, val fallback: Boolean)
    data class ProbeState(val at: Long, val ok: Boolean)

    @Volatile private var channelCache: ChannelCache? = null
    @Volatile private var sourceProbe = ProbeState(0L, false)

    /** FM 曲池音源偏好：auto（汽水优先+酷我兜底）/ soda（强制汽水）/ kw（仅酷我）。 */
    @Volatile var sourcePreference: String = "auto"

    /** 清目录与汽水判活缓存（数据源更新后立即重探）。 */
    fun clearCaches() {
        channelCache = null
        sourceProbe = ProbeState(0L, false)
    }

    /** 纯逻辑：兜底目录短 TTL、成功目录长 TTL，避免一次失败锁死一小时。 */
    fun channelCacheValid(c: ChannelCache, now: Long): Boolean =
        now - c.at < (if (c.fallback) CHANNEL_FALLBACK_TTL else CHANNEL_TTL)

    /** 纯逻辑：判活成功 30 分钟有效、失败仅 3 分钟，恢复后快速切回汽水。 */
    fun probeCacheValid(p: ProbeState, now: Long): Boolean =
        p.at > 0 && now - p.at < (if (p.ok) SOURCE_PROBE_OK_TTL else SOURCE_PROBE_FAIL_TTL)

    fun channels(now: Long = System.currentTimeMillis(), force: Boolean = false): List<Channel> {
        val cached = channelCache
        if (!force && cached != null && channelCacheValid(cached, now)) return cached.list
        val live = runCatching {
            val qs = "aid=386088&app_name=luna_pc&region=cn&device_id=$now&iid=${now + 1}&version_name=3.3.0&version_code=30030000&device_platform=windows&device_type=Windows"
            val j = JSONObject(Http.get("$FEED_MODE?$qs", mapOf("User-Agent" to "LunaPC/3.3.0(359450208)",
                "x-luna-background-type" to "foreground", "x-luna-is-background-req" to "0"), timeoutMs = 8000).body)
            val blocks = j.optJSONArray("feed_mode_block") ?: return@runCatching emptyList()
            val out = ArrayList<Channel>()
            val seen = HashSet<String>()
            for (i in 0 until blocks.length()) {
                val modes = blocks.optJSONObject(i)?.optJSONArray("feed_mode") ?: continue
                for (k in 0 until modes.length()) {
                    val scene = modes.optJSONObject(k)?.optJSONObject("entity")?.optJSONObject("feed_scene_mode")
                    val key = scene?.optString("sub_queue_type").orEmpty()
                    val name = modes.optJSONObject(k)?.optString("text").orEmpty()
                    if (key.isBlank() || name.isBlank() || !seen.add(key)) continue
                    val r = RECIPES[key]
                    out.add(Channel(key, name, r?.desc ?: "$name · 汽水听歌模式", r?.rate ?: 1f))
                }
            }
            out
        }.getOrDefault(emptyList())
        val fallback = live.isEmpty()
        val merged = LinkedHashMap<String, Channel>()
        // 三大核心模式固定在最顶端，在线目录只补充其余场景频道
        FM_TABS.forEach { merged[it.key] = it }
        (live + FALLBACK_CHANNELS).forEach { if (it.key !in merged) merged[it.key] = it }
        val list = merged.values.toList()
        channelCache = ChannelCache(list, now, fallback)
        return list
    }

    /** 汽水判活：3 次短间隔重试，避免单次网络抖动造成长期降级酷我。 */
    fun sodaAvailable(now: Long = System.currentTimeMillis()): Boolean {
        val p = sourceProbe
        if (probeCacheValid(p, now)) return p.ok
        var ok = false
        for (i in 0 until SOURCE_PROBE_RETRIES) {
            ok = runCatching { BuiltinSources.searchSongs("soda", "音乐", 1, 3).songs.isNotEmpty() }.getOrDefault(false)
            if (ok) break
            if (i + 1 < SOURCE_PROBE_RETRIES) Thread.sleep(SOURCE_PROBE_RETRY_GAP)
        }
        sourceProbe = ProbeState(now, ok)
        return ok
    }

    fun activeSources(now: Long = System.currentTimeMillis()): List<String> =
        if (sodaAvailable(now)) listOf("soda", "kw") else listOf("kw")

    /** 按用户偏好选择建池源；强制汽水时不因判活缓存静默降级。 */
    fun preferredSources(now: Long = System.currentTimeMillis()): List<String> = when (sourcePreference) {
        "soda" -> listOf("soda")
        "kw" -> listOf("kw")
        else -> activeSources(now)
    }

    fun sourceLabel(now: Long = System.currentTimeMillis()): String = when (sourcePreference) {
        "soda" -> "汽水音乐（强制）"
        "kw" -> "酷我音乐"
        else -> if (sodaAvailable(now)) "汽水音乐优先 · 酷我兜底" else "酷我音乐（汽水暂不可用）"
    }

    fun keywordsFor(ch: Channel): List<String> {
        val r = RECIPES[ch.key]
        val kw = r?.keywords
        if (!kw.isNullOrEmpty()) return kw
        val base = listOf(ch.name)
        val extra = r?.extra ?: emptyList()
        return (base + extra).filter { it.isNotBlank() }
    }

    /** 按频道取曲目池：汽水优先（探活通过时）+ 酷我兜底；每次建池按当前源态选源，不锁死旧池。 */
    fun pool(ch: Channel, limit: Int = 60, now: Long = System.currentTimeMillis()): List<OnlineSong> {
        val keywords = keywordsFor(ch)
        val songs = ArrayList<OnlineSong>()
        val seen = HashSet<String>()
        for (src in preferredSources(now)) {
            for (kw in keywords) {
                if (songs.size >= limit) break
                val pls = runCatching { BuiltinSources.searchCollections(src, "playlist", kw, 1, 6) }.getOrNull()
                val pl = pls?.collections?.maxByOrNull { it.songCount } ?: pls?.collections?.firstOrNull()
                if (pl != null) {
                    val detail = runCatching { BuiltinSources.collectionDetail(src, "playlist", pl.id) }.getOrNull()
                    if (detail != null) for (s in detail.second) {
                        if (seen.add(s.key)) songs.add(s.copy(rate = ch.rate))
                        if (songs.size >= limit) break
                    }
                }
                if (songs.size >= limit) break
                val search = runCatching { BuiltinSources.searchSongs(src, kw, 1, 30) }.getOrNull()
                search?.songs?.forEach { s ->
                    if (seen.add(s.key)) songs.add(s.copy(rate = ch.rate))
                }
            }
            if (songs.size >= limit) break
        }
        return songs
    }

    fun isFmTab(key: String): Boolean = key == "fresh" || key == "fm" || key == "familiar"

    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")
}
