package com.gusi.music.local.online

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.spec.X509EncodedKeySpec
import java.util.Base64
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlin.random.Random

/**
 * 手机端内置在线数据源：协议与服务端 server/src/online 目录对齐（酷我/网易云/咪咕/酷狗/汽水）。
 * 所有请求直接由手机端发出，不依赖 NAS；失败时由 OnlineRepository 交给第三方源竞速补齐。
 */
object BuiltinSources {

    const val KW_REFERER = "http://www.kuwo.cn/"
    const val WY_REFERER = "https://music.163.com/"
    const val MG_REFERER = "https://music.migu.cn/"
    const val SODA_REFERER = "https://music.douyin.com/"

    data class SourceDef(val id: String, val name: String, val abilities: List<String>)

    val SOURCES = listOf(
        SourceDef("kw", "酷我音乐", listOf("search", "albums", "playlists", "artists", "playlist-detail", "rec-playlists", "lyric")),
        SourceDef("wy", "网易云音乐", listOf("search", "albums", "playlists", "artists", "boards", "playlist-detail", "rec-playlists", "lyric")),
        SourceDef("mg", "咪咕音乐", listOf("search", "albums", "playlists", "artists", "playlist-detail", "album-detail", "rec-playlists", "lyric")),
        SourceDef("kg", "酷狗音乐", listOf("search", "lyric")),
        SourceDef("soda", "汽水音乐", listOf("search", "playlists", "playlist-detail", "rec-playlists", "lyric")),
    )

    fun sourceName(source: String): String = SOURCES.firstOrNull { it.id == source }?.name ?: source

    /** 能力表：广场卡片只从真实支持详情的来源产生，点击后按此区分「不支持」与「请求失败」。 */
    fun supportsDetail(source: String, type: String): Boolean = when (source) {
        "kw", "wy", "soda" -> type == "playlist"
        "mg" -> type == "playlist" || type == "album"
        else -> false
    }

    fun streamReferer(source: String): String = when (source) {
        "soda" -> SODA_REFERER
        "wy" -> WY_REFERER
        "mg" -> MG_REFERER
        "kg" -> "https://www.kugou.com/"
        else -> KW_REFERER
    }

    // ---------------- 搜索：单曲 ----------------

    fun searchSongs(source: String, keyword: String, page: Int, size: Int): OnlineSearchPage = when (source) {
        "kw" -> kwSearch(keyword, page, size)
        "wy" -> wySearch(keyword, page, size)
        "mg" -> mgSearch(keyword, page, size)
        "kg" -> kgSearch(keyword, page, size)
        "soda" -> sodaSearch(keyword, page, size)
        else -> OnlineSearchPage()
    }

    fun searchCollections(source: String, type: String, keyword: String, page: Int, size: Int): OnlineSearchPage = when (source) {
        "kw" -> kwSearchCollections(type, keyword, page, size)
        "wy" -> wySearchCollections(type, keyword, page, size)
        "mg" -> mgSearchCollections(type, keyword, page, size)
        "soda" -> if (type == "playlist") sodaSearchPlaylists(keyword, page, size) else OnlineSearchPage()
        else -> OnlineSearchPage()
    }

    /** 展开歌单/专辑详情；返回 null 表示该源不支持此类型，支持的源保留真实异常供 UI 区分网络/解析失败。 */
    fun collectionDetail(source: String, type: String, id: String): Pair<OnlineCollection, List<OnlineSong>>? {
        if (!supportsDetail(source, type)) return null
        return when (source) {
            "kw" -> kwPlaylistDetail(id)
            "wy" -> wyPlaylistDetail(id)
            "mg" -> if (type == "album") mgAlbumDetail(id) else mgPlaylistDetail(id)
            "soda" -> sodaPlaylistDetail(id)
            else -> null
        }
    }

    fun playUrl(source: String, id: String): String = when (source) {
        "kw" -> kwPlayUrl(id)
        "wy" -> wyPlayUrl(id)
        "mg" -> mgPlayUrl(id)
        "soda" -> sodaPlayUrl(id)
        "kg" -> throw IllegalStateException("酷狗内置直链暂不可用（由第三方音源解析）")
        else -> throw IllegalStateException("未知在线源：$source")
    }

    fun lyric(source: String, id: String): OnlineLyric = when (source) {
        "kw" -> kwLyric(id)
        "wy" -> wyLyric(id)
        "mg" -> mgLyric(id)
        "kg" -> kgLyric(id)
        "soda" -> sodaLyric(id)
        else -> OnlineLyric()
    }

    /**
     * 酷我歌词（第十一轮）：m.kuwo.cn songinfoandlrc 公开通道，与服务端 kwLyric 同口径；
     * lineLyric 带 lrcx 逐字标签时原样拼回，LyricParser 负责逐字解析/脏句校验。
     */
    private fun kwLyric(rid: String): OnlineLyric = runCatching {
        val id = rid.removePrefix("MUSIC_")
        if (!id.all { it.isDigit() } || id.isEmpty()) return@runCatching OnlineLyric()
        val body = Http.get(
            "http://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=$id",
            mapOf("Referer" to KW_REFERER),
        ).body
        val list = JSONObject(body).optJSONObject("data")?.optJSONArray("lrclist") ?: return@runCatching OnlineLyric()
        val sb = StringBuilder()
        for (i in 0 until list.length()) {
            val it = list.optJSONObject(i) ?: continue
            val t = it.optDouble("time", -1.0)
            val line = it.optString("lineLyric").trim()
            if (t < 0 || line.isEmpty()) continue
            val ms = (t * 1000).toLong()
            sb.append("[%02d:%02d.%03d]".format(ms / 60000, (ms / 1000) % 60, ms % 1000)).append(line).append('\n')
        }
        OnlineLyric(sb.toString())
    }.getOrDefault(OnlineLyric())

    /**
     * 按「歌名 + 歌手」跨源补全歌词：酷我直查无果/酷狗无文本 hash 时的兜底。
     * 只访问已启用的内置源，命中后直接返回标准 LRC。
     */
    fun lyricByText(name: String, singer: String, durationMs: Long, enabled: List<String>): OnlineLyric {
        if (name.isBlank()) return OnlineLyric()
        val q = if (singer.isBlank()) name else "$name ${singer.substringBefore("、")}"
        if ("wy" in enabled) {
            val r = runCatching {
                val j = WyCrypto.weapiPost("/weapi/search/get", JSONObject().put("s", q).put("type", 1)
                    .put("offset", 0).put("limit", 5).put("total", false))
                val arr = j.optJSONObject("result")?.optJSONArray("songs")
                val want = OnlineSong.normalize(name, true)
                val hit = (0 until (arr?.length() ?: 0)).mapNotNull { arr?.optJSONObject(it) }
                    .firstOrNull { OnlineSong.normalize(it.optString("name"), true) == want }
                    ?: arr?.optJSONObject(0)
                val id = hit?.optString("id").orEmpty()
                if (id.isNotBlank()) wyLyric(id) else OnlineLyric()
            }.getOrDefault(OnlineLyric())
            if (r.lrc.isNotBlank()) return r
        }
        if ("kg" in enabled) {
            val r = runCatching { kgLyricByText(name, singer, durationMs) }.getOrDefault(OnlineLyric())
            if (r.lrc.isNotBlank()) return r
        }
        return OnlineLyric()
    }

    val WY_BOARDS = listOf(
        "19723756" to "飙升榜", "3778678" to "热歌榜", "3779629" to "新歌榜",
        "2884035" to "原创榜", "745956260" to "韩语榜", "2250011882" to "抖音榜",
        "1978921795" to "电音榜", "71384707" to "古典榜", "71385702" to "ACG 榜",
        "2809513713" to "欧美热歌榜", "2809577409" to "欧美新歌榜", "5059644681" to "日语榜",
        "5059633707" to "摇滚榜", "5059642708" to "国风榜", "5059661515" to "民谣榜",
        "60198" to "Billboard 榜", "60131" to "日本 Oricon 榜",
    )

    fun boardList(source: String, bid: String, limit: Int): OnlineSearchPage {
        if (source != "wy") return OnlineSearchPage()
        val j = WyCrypto.weapiPost("/weapi/v3/playlist/detail", JSONObject().put("id", bid.toLongOrNull() ?: 0).put("n", 100000).put("s", 8))
        val ids = j.optJSONObject("playlist")?.optJSONArray("trackIds")?.let { arr ->
            (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.optLong("id") }.filter { it > 0 }
        }.orEmpty()
        if (ids.isEmpty()) return OnlineSearchPage()
        val slice = ids.take(minOf(limit, 500))
        val c = slice.joinToString(",", "[", "]") { "{\"id\":$it}" }
        val detail = WyCrypto.weapiPost("/weapi/v3/song/detail", JSONObject().put("c", c).put("ids", slice.joinToString(",", "[", "]")))
        val songs = (0 until (detail.optJSONArray("songs")?.length() ?: 0)).mapNotNull { detail.optJSONArray("songs")?.optJSONObject(it) }
        return OnlineSearchPage(songs = songs.map { wySong(it) }, total = slice.size, size = limit)
    }

    /** 网易云广场分页关键词轮换，配合 page 实现持续拉取更多真实歌单。 */
    private val WY_PLAZA_KEYWORDS = listOf(
        "热门", "华语", "流行", "经典", "民谣", "摇滚", "古风", "轻音乐", "英文", "怀旧", "情歌", "二次元",
    )

    /** 广场热门标签分组（对齐服务端 server/src/online/plaza.ts，按组「换一批」交错去重）。 */
    private val PLAZA_TAG_GROUPS = listOf(
        listOf("热歌", "华语流行", "经典老歌", "网络热歌"),
        listOf("粤语", "民谣", "摇滚", "电子"),
        listOf("古风", "二次元", "纯音乐", "轻音乐"),
        listOf("说唱", "爵士", "英文", "日韩"),
        listOf("情歌", "怀旧", "钢琴", "dj"),
    )

    /** 纯逻辑：把 [[a1,a2],[b1,b2]] 拉平成 a1,b1,a2,b2，让标签多样性前置。 */
    internal fun <T> interleave(groups: List<List<T>>): List<T> {
        val out = ArrayList<T>()
        val max = groups.maxOfOrNull { it.size } ?: 0
        for (i in 0 until max) for (g in groups) if (i < g.size) out.add(g[i])
        return out
    }

    internal fun dedupeCollections(list: List<OnlineCollection>, limit: Int): List<OnlineCollection> {
        val seen = HashSet<String>()
        val out = ArrayList<OnlineCollection>()
        for (c in list) {
            if (c.id.isBlank() || !seen.add(c.id)) continue
            out.add(c)
            if (out.size >= limit) break
        }
        return out
    }

    /** 多标签并发按页取歌单并交错去重（单标签失败只丢该组，全空才返回空）。 */
    private fun plazaByTags(limit: Int, batch: Int, page: Int, search: (String, Int) -> List<OnlineCollection>): List<OnlineCollection> {
        val tags = PLAZA_TAG_GROUPS[Math.floorMod(batch, PLAZA_TAG_GROUPS.size)]
        val pool = Executors.newFixedThreadPool(tags.size)
        try {
            val tasks = tags.map { tag -> pool.submit(Callable { runCatching { search(tag, page) }.getOrDefault(emptyList()) }) }
            val groups = tasks.map { runCatching { it.get(8000, TimeUnit.MILLISECONDS) }.getOrDefault(emptyList()) }
            return dedupeCollections(interleave(groups), limit)
        } finally {
            pool.shutdownNow()
        }
    }

    /**
     * 各平台真实推荐歌单：不跨源伪造归属，每张卡片都能用自身 source/id 展开真实详情。
     * - wy：首批官方个性化推荐 + 关键词分页搜索，后续批次按关键词轮换分页拉取；
     * - kw / mg / soda：对齐服务端 plaza.ts 的多标签交错聚合，按 batch 递增页码，汽水首批叠加 discover/mix；
     * - kg：无公开歌单接口，返回空（广场不展示，不拿酷我歌单冒充）。
     */
    fun recPlaylists(source: String, limit: Int, batch: Int = 0): List<OnlineCollection> = when (source) {
        "wy" -> {
            val keywords = WY_PLAZA_KEYWORDS
            val start = Math.floorMod(batch, keywords.size)
            val page = batch / keywords.size + 1
            fun personalized(offset: Int): List<OnlineCollection> = runCatching {
                val j = WyCrypto.weapiPost("/weapi/personalized/playlist", JSONObject()
                    .put("limit", limit).put("n", limit).put("total", true).put("offset", offset))
                val arr = j.optJSONArray("result")
                (0 until (arr?.length() ?: 0)).mapNotNull { arr?.optJSONObject(it) }.mapNotNull { p ->
                    val id = p.optString("id").ifBlank { return@mapNotNull null }
                    OnlineCollection("wy", "playlist", id, cleanText(p.optString("name", "未知歌单")),
                        p.optString("picUrl"), wyCreator(p), p.optInt("trackCount"))
                }
            }.getOrDefault(emptyList())
            // 主关键词按页拉取，单个关键词失败时顺延备选关键词补齐本批
            val searched = ArrayList<OnlineCollection>()
            for (i in 0 until minOf(3, keywords.size)) {
                if (searched.size >= limit) break
                val kw = keywords[(start + i) % keywords.size]
                val p = if (i == 0) page else 1
                val part = runCatching { wySearchCollections("playlist", kw, p, limit * 2).collections }
                    .getOrDefault(emptyList())
                for (c in part) if (searched.none { it.id == c.id }) searched.add(c)
            }
            // 搜索通道整体不可用时的兜底：个性化推荐接口按 offset 继续取歌单
            val fallback = if (searched.isEmpty()) personalized(batch * limit) else emptyList()
            dedupeCollections(personalized(0) + searched + fallback, limit)
        }
        "kw" -> plazaByTags(limit, batch, batch + 1) { tag, page ->
            kwSearchCollections("playlist", tag, page, 24).collections
        }
        "mg" -> plazaByTags(limit, batch, batch + 1) { tag, page ->
            mgSearchCollections("playlist", tag, page, 24).collections
        }
        "soda" -> dedupeCollections(
            plazaByTags(limit, batch, batch + 1) { tag, page ->
                sodaSearchPlaylists(tag, page, 16).collections
            } + if (batch == 0) runCatching { sodaDiscoverMixPlaylists("") }.getOrDefault(emptyList()) else emptyList(),
            limit,
        )
        else -> emptyList()
    }

    /** 粘贴分享链接导入歌单/专辑（对齐 server/src/online/index.ts importOnlineUrl） */
    fun importUrl(raw: String): Pair<OnlineCollection, List<OnlineSong>> {
        val url = raw.trim()
        val wy = Regex("(?:music\\.163\\.com/(?:#/)?|y\\.music\\.163\\.com/m/)(playlist|album)[?/]?(?:[^#]*&)?id=(\\d{1,16})|music\\.163\\.com/(?:#/)?(playlist|album)/(\\d{1,16})", RegexOption.IGNORE_CASE).find(url)
        if (wy != null) {
            val type = (wy.groupValues[1] + wy.groupValues[3]).lowercase()
            val id = wy.groupValues[2] + wy.groupValues[4]
            return collectionDetail("wy", type, id) ?: throw IllegalStateException("该平台暂不支持导入此类型")
        }
        val kw = Regex("kuwo\\.cn/(playlist_detail|album_detail)/(\\d{1,16})", RegexOption.IGNORE_CASE).find(url)
        if (kw != null) {
            val type = if (kw.groupValues[1].startsWith("album")) "album" else "playlist"
            return collectionDetail("kw", type, kw.groupValues[2]) ?: throw IllegalStateException("该平台暂不支持导入此类型")
        }
        val mg = Regex("music\\.migu\\.cn/v3/music/(playlist|album)/(\\d{1,24})", RegexOption.IGNORE_CASE).find(url)
        if (mg != null) {
            return collectionDetail("mg", mg.groupValues[1], mg.groupValues[2]) ?: throw IllegalStateException("该平台暂不支持导入此类型")
        }
        throw IllegalArgumentException("无法识别的分享链接（支持网易云/酷我/咪咕歌单或专辑链接）")
    }

    // ============================== 酷我 ==============================

    // 不使用后行断言：Android ICU 的 PatternNative 与 OpenJDK 对 look-behind 的语法约束不同，
    // 类静态初始化期编译失败会抛 PatternSyntaxException 并让启动后台线程崩溃。
    // 用捕获组保留前置分隔符 + 零宽先行断言判定闭合引号，在 JVM 与 Android 上语义一致。
    private val KW_SINGLE_RE = Regex("([:,\\[{]\\s*)'|(\\{)'|'(?=(?:,\\s*'|:|\\}|\\]))")

    fun kwParseJson(text: String): JSONObject {
        val start = text.indexOf('{')
        if (start < 0) throw IllegalStateException("酷我接口响应格式异常")
        if (text.substring(0, start).contains("404")) throw IllegalStateException("酷我接口 404")
        val fixed = KW_SINGLE_RE.replace(text.substring(start)) { m -> m.groupValues[1] + m.groupValues[2] + "\"" }
        return JSONObject(fixed)
    }

    private fun kwClean(raw: Any?): String {
        var s = raw?.toString().orEmpty()
        s = s.replace(Regex("\\\\+u([0-9a-fA-F]{4})")) { m -> m.groupValues[1].toInt(16).toChar().toString() }
        s = s.replace(Regex("\\\\([&,'\"、])"), "$1")
        return cleanText(s)
    }

    /** 酷我歌单/专辑封面缩略图后缀升级到 _500，避免广场与详情卡片模糊。 */
    internal fun kwUpgradePic(pic: String): String =
        if (Regex("_\\d+\\.(?:jpg|jpeg|png|webp)$", RegexOption.IGNORE_CASE).containsMatchIn(pic)) {
            pic.replace(Regex("_\\d+(\\.(?:jpg|jpeg|png|webp))$", RegexOption.IGNORE_CASE), "_500$1")
        } else pic

    private val HTML_ENTITY = Regex("&(?:#x([0-9a-fA-F]{1,6})|#(\\d{1,7})|([a-zA-Z][a-zA-Z0-9]{1,12}));")
    private val HTML_ENTITIES = mapOf(
        "nbsp" to " ", "amp" to "&", "apos" to "'", "quot" to "\"", "lt" to "<", "gt" to ">",
        "mdash" to "—", "ndash" to "–", "hellip" to "…", "copy" to "©",
    )

    /**
     * 统一文本清洗：解码上游 HTML 实体、去除 CDATA 残渣与私用区图标字符（如酷我昵称 U+E081）、
     * 折叠空白。表情符号（U+1F300+）正常保留，不误伤歌单名中的 🔥/🎤。
     */
    internal fun cleanText(raw: Any?): String {
        var s = raw?.toString().orEmpty()
        s = s.replace("]]>", "").replace("<![CDATA[", "")
        s = HTML_ENTITY.replace(s) { m ->
            val hex = m.groupValues[1]
            val dec = m.groupValues[2]
            val name = m.groupValues[3].lowercase()
            when {
                hex.isNotBlank() -> hex.toIntOrNull(16)?.let { safeCodePoint(it) } ?: m.value
                dec.isNotBlank() -> dec.toIntOrNull()?.let { safeCodePoint(it) } ?: m.value
                else -> HTML_ENTITIES[name] ?: m.value
            }
        }
        return s.replace(Regex("[\\uE000-\\uF8FF\\u0000-\\u001F\\u200B\\uFEFF]"), "")
            .replace(Regex("\\s+"), " ").trim()
    }

    private fun safeCodePoint(cp: Int): String = when {
        cp in 0x20..0x10FFFF && (cp !in 0xD800..0xDFFF) && (cp !in 0xE000..0xF8FF) -> String(Character.toChars(cp))
        else -> ""
    }

    private fun kwUrl(ft: String, keyword: String, page: Int, size: Int): String =
        "https://search.kuwo.cn/r.s?all=${enc(keyword)}&ft=$ft&itemset=web_2013&client=kt&pn=${page - 1}&rn=$size&rformat=json&encoding=utf8&vipver=1"

    private fun kwSearch(keyword: String, page: Int, size: Int): OnlineSearchPage {
        val j = kwParseJson(Http.get(kwUrl("music", keyword, page, size), mapOf("Referer" to KW_REFERER)).body)
        val arr = j.optJSONArray("abslist")
        val list = (0 until (arr?.length() ?: 0)).mapNotNull { arr?.optJSONObject(it) }.mapNotNull { it ->
            val rid = it.optString("MUSICRID").ifBlank { it.optString("MP3RID") }
            if (rid.isBlank()) return@mapNotNull null
            val pic = it.optString("web_albumpic_short")
            OnlineSong("kw", rid, kwClean(it.opt("NAME") ?: it.opt("SONGNAME") ?: "未知歌曲"),
                kwClean(it.opt("ARTIST") ?: it.opt("AARTIST") ?: "未知歌手").replace("&", "、"),
                kwClean(it.opt("ALBUM")), (it.optInt("DURATION", 0) * 1000L),
                if (pic.isNotBlank()) "http://img3.sycdn.kuwo.cn/star/albumcover/" + pic.replaceFirst(Regex("^120/"), "240/") else "")
        }
        return OnlineSearchPage(list, j.optInt("TOTAL", 0), size = size, hasMore = page * size < j.optInt("TOTAL", 0))
    }

    private fun kwSearchCollections(type: String, keyword: String, page: Int, size: Int): OnlineSearchPage {
        val ft = when (type) { "album" -> "album"; "playlist" -> "playlist"; else -> "artist" }
        val j = kwParseJson(Http.get(kwUrl(ft, keyword, page, size), mapOf("Referer" to KW_REFERER)).body)
        val arr = j.optJSONArray(if (ft == "album") "albumlist" else "abslist")
        val list = (0 until (arr?.length() ?: 0)).mapNotNull { arr?.optJSONObject(it) }.mapNotNull { it ->
            val id = it.optString("albumid").ifBlank { it.optString("id") }
                .ifBlank { it.optString("playlistid") }.ifBlank { it.optString("ARTISTID").ifBlank { it.optString("DC_TARGETID") } }
            if (id.isBlank()) return@mapNotNull null
            val pic = it.optString("pic").ifBlank { it.optString("hts_pic") }
                .ifBlank { it.optString("img") }.ifBlank { it.optString("hts_img") }
                .ifBlank { it.optString("PICPATH") }
            val base = j.optString("BASEPICPATH", "http://img1.kuwo.cn/star/starheads/")
            val fullPic = when {
                pic.isBlank() -> ""
                pic.startsWith("http") -> if (ft == "artist") pic else kwUpgradePic(pic)
                ft == "artist" -> base + pic.replaceFirst(Regex("^120/"), "240/")
                else -> kwUpgradePic(pic)
            }
            OnlineCollection("kw", type, id,
                kwClean(it.opt("name") ?: it.opt("ALBUM") ?: it.opt("ARTIST") ?: "未知"),
                fullPic,
                kwClean(it.opt("artist") ?: it.opt("aartist") ?: it.opt("nickname") ?: it.opt("AARTIST") ?: it.opt("COUNTRY") ?: ""),
                it.optInt("songnum").let { n -> if (n > 0) n else it.optInt("SONGNUM") })
        }
        return OnlineSearchPage(collections = list, total = j.optInt("TOTAL", 0), size = size)
    }

    private fun kwPlayUrl(rid: String): String {
        if (!Regex("^MUSIC_[0-9A-Za-z]{1,40}$").matches(rid)) throw IllegalArgumentException("rid 非法")
        val text = Http.get("https://antiserver.kuwo.cn/anti.s?type=convert_url3&rid=${enc(rid)}&format=mp3",
            mapOf("Referer" to KW_REFERER)).body
        val url = runCatching { JSONObject(text).optString("url") }.getOrDefault("")
        if (!url.startsWith("http")) throw IllegalStateException("酷我未返回可播放地址（可能版权受限）")
        return url
    }

    private fun kwPlaylistDetail(id: String): Pair<OnlineCollection, List<OnlineSong>> {
        if (!Regex("^\\d{1,16}$").matches(id)) throw IllegalArgumentException("酷我歌单 id 非法")
        val items = ArrayList<OnlineSong>()
        var info: OnlineCollection? = null
        var total = 0
        for (pn in 0 until 5) {
            val u = "http://nplserver.kuwo.cn/pl.svc?op=getlistinfo&pid=$id&pn=$pn&rn=100&encode=utf8&keyset=pl2012&identity=kuwo&pcmp4=1&vipver=MUSIC_9.1.1.2&newver=1"
            val j = JSONObject(Http.get(u, mapOf("Referer" to KW_REFERER)).body)
            if (j.optString("result") != "ok") throw IllegalStateException("酷我歌单不存在或已下架")
            total = j.optInt("total")
            if (info == null) info = OnlineCollection("kw", "playlist", j.optString("id", id),
                kwClean(j.opt("title") ?: "未知歌单"), kwUpgradePic(j.optString("pic")), kwClean(j.opt("uname") ?: ""), total)
            val arr = j.optJSONArray("musiclist") ?: break
            for (i in 0 until arr.length()) {
                val it = arr.optJSONObject(i) ?: continue
                val rid = it.optString("id").trim()
                if (!Regex("^\\d{1,16}$").matches(rid)) continue
                items.add(OnlineSong("kw", "MUSIC_$rid", kwClean(it.opt("name") ?: "未知歌曲"),
                    kwClean(it.opt("artist") ?: "未知歌手").replace("&", "、"), kwClean(it.opt("album") ?: ""),
                    it.optInt("duration") * 1000L, it.optString("albumpic").replace("/120/", "/240/")))
            }
            if (arr.length() == 0 || items.size >= total) break
        }
        return (info ?: throw IllegalStateException("酷我歌单不存在")) to items
    }

    // ============================== 网易云 ==============================

    private fun wySong(s: JSONObject): OnlineSong {
        val al = s.optJSONObject("album") ?: s.optJSONObject("al")
        return OnlineSong("wy", s.optString("id"),
            s.optString("name", "未知歌曲"), wyJoinSingers(s.optJSONArray("ar") ?: s.optJSONArray("artists")),
            al?.optString("name").orEmpty(),
            s.optLong("dt", s.optLong("duration")),
            al?.optString("picUrl").orEmpty().let { if (it.startsWith("http")) it else "" })
    }

    private fun wyJoinSingers(arr: JSONArray?): String {
        if (arr == null) return ""
        val out = ArrayList<String>()
        for (i in 0 until arr.length()) arr.optJSONObject(i)?.optString("name")?.takeIf { it.isNotBlank() }?.let { out.add(it) }
        return out.joinToString("、")
    }

    private fun wySearch(keyword: String, page: Int, size: Int): OnlineSearchPage {
        val j = runCatching {
            WyCrypto.weapiPost("/weapi/search/get", JSONObject().put("s", keyword).put("type", 1)
                .put("offset", size * (page - 1)).put("limit", size).put("total", page == 1))
        }.getOrElse {
            WyCrypto.eapiPost("/api/search/song/list/page", JSONObject().put("keyword", keyword)
                .put("needCorrect", "1").put("channel", "typing").put("offset", size * (page - 1))
                .put("scene", "normal").put("total", page == 1).put("limit", size))
        }
        val songs = j.optJSONObject("result")?.optJSONArray("songs")
        val resources = j.optJSONObject("data")?.optJSONArray("resources")
        val list = ArrayList<OnlineSong>()
        if (songs != null) for (i in 0 until songs.length()) songs.optJSONObject(i)?.let { list.add(wySong(it)) }
        if (resources != null) for (i in 0 until resources.length()) {
            val it = resources.optJSONObject(i)?.optJSONObject("baseInfo")?.optJSONObject("simpleSongData") ?: continue
            list.add(wySong(it))
        }
        val total = j.optJSONObject("result")?.optInt("songCount", 0) ?: j.optJSONObject("data")?.optInt("totalCount", 0) ?: list.size
        return OnlineSearchPage(list, total, size, page * size < total)
    }

    /** 网易云 creator 可能是 JSONObject、JSON 字符串或别名数组；optString 会直接序列化对象，需先按类型提取昵称。 */
    internal fun wyCreator(it: JSONObject): String {
        val raw = it.opt("creator")
        val name = when (raw) {
            is JSONObject -> raw.optString("nickname")
            is String -> runCatching { JSONObject(raw).optString("nickname") }.getOrDefault(raw)
            else -> ""
        }
        return name.ifBlank { it.optJSONArray("alias")?.optString(0).orEmpty() }
    }

    /** 走 weapi 加密搜索通道；旧的 /api/search/get/web 明文接口在移动端常被限流返回 code=405。 */
    private fun wySearchCollections(type: String, keyword: String, page: Int, size: Int): OnlineSearchPage {
        val t = when (type) { "album" -> 10; "playlist" -> 1000; else -> 100 }
        val j = WyCrypto.weapiPost("/weapi/cloudsearch/get/web", JSONObject()
            .put("s", keyword).put("type", t)
            .put("limit", size).put("offset", size * (page - 1))
            .put("csrf_token", "")).optJSONObject("result")
        val key = when (type) { "album" -> "albums"; "playlist" -> "playlists"; else -> "artists" }
        val arr = j?.optJSONArray(key)
        val list = (0 until (arr?.length() ?: 0)).mapNotNull { arr?.optJSONObject(it) }.mapNotNull { it ->
            val id = it.optString("id").ifBlank { return@mapNotNull null }
            val pic = it.optString("picUrl").ifBlank { it.optString("coverImgUrl") }
            OnlineCollection("wy", type, id, it.optString("name", "未知"),
                if (pic.startsWith("http")) pic else "",
                wyCreator(it),
                it.optInt("size", it.optInt("trackCount", it.optInt("musicSize"))))
        }
        val total = j?.optInt(when (type) { "album" -> "albumCount"; "playlist" -> "playlistCount"; else -> "artistCount" }, 0) ?: list.size
        return OnlineSearchPage(collections = list, total = total, size = size)
    }

    private fun wyPlaylistDetail(id: String): Pair<OnlineCollection, List<OnlineSong>> {
        if (!Regex("^\\d{1,16}$").matches(id)) throw IllegalStateException("网易云歌单 id 非法")
        val j = JSONObject(Http.post("https://music.163.com/api/v6/playlist/detail?id=$id&n=1000&s=8", "",
            mapOf("Referer" to WY_REFERER, "Content-Type" to "application/x-www-form-urlencoded")).body)
        val pl = j.optJSONObject("playlist") ?: throw IllegalStateException("歌单不存在或已被删除")
        val ids = pl.optJSONArray("trackIds")?.let { arr ->
            (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.optLong("id") }.filter { it > 0 }
        }.orEmpty()
        val list = ArrayList<OnlineSong>()
        val seen = HashSet<String>()
        for (i in ids.indices step 100) {
            val batch = ids.subList(i, minOf(i + 100, ids.size))
            val c = batch.joinToString(",", "[", "]") { "{\"id\":$it}" }
            val d = runCatching {
                WyCrypto.eapiPost("/api/song/detail", JSONObject().put("ids", batch.joinToString(",", "[", "]")).put("c", c))
            }.getOrNull() ?: break
            val songs = d.optJSONArray("songs") ?: break
            for (k in 0 until songs.length()) songs.optJSONObject(k)?.let { s ->
                if (seen.add(s.optString("id"))) list.add(wySong(s))
            }
        }
        // eapi 批量详情偶发返回空时，回退 v6 详情内嵌的 tracks（含前 10 首真实曲目）
        if (list.isEmpty()) {
            val arr = pl.optJSONArray("tracks")
            for (k in 0 until (arr?.length() ?: 0)) arr?.optJSONObject(k)?.let { s ->
                if (seen.add(s.optString("id"))) list.add(wySong(s))
            }
        }
        if (list.isEmpty()) throw IllegalStateException("网易云歌单曲目暂不可用")
        val info = OnlineCollection("wy", "playlist", id, pl.optString("name", "未知歌单"),
            pl.optString("coverImgUrl"), pl.optJSONObject("creator")?.optString("nickname").orEmpty(),
            pl.optInt("trackCount", list.size))
        return info to list
    }

    private fun wyPlayUrl(id: String): String {
        val channels: List<() -> JSONObject> = listOf(
            { WyCrypto.eapiPost("/api/song/enhance/player/url", JSONObject().put("ids", "[" + id + "]").put("br", 128000).put("level", "standard")) },
            { WyCrypto.eapiPost("/api/song/enhance/player/url", JSONObject().put("ids", "[" + id + "]").put("br", 320000).put("level", "exhigh")) },
            { WyCrypto.weapiPost("/weapi/song/enhance/player/url", JSONObject().put("ids", "[" + id + "]").put("br", 128000).put("level", "standard")) },
        )
        for (ch in channels) {
            val url = runCatching { ch().optJSONArray("data")?.optJSONObject(0)?.optString("url").orEmpty() }.getOrDefault("")
            if (url.startsWith("http")) return url
        }
        val legacy = Http.get("https://music.163.com/api/song/enhance/player/url?id=$id&ids=%5B$id%5D&br=128000", mapOf("Referer" to WY_REFERER)).body
        val url = runCatching { JSONObject(legacy).optJSONArray("data")?.optJSONObject(0)?.optString("url").orEmpty() }.getOrDefault("")
        if (url.startsWith("http")) return url
        throw IllegalStateException("该歌曲暂无可播放地址（版权或 VIP 受限）")
    }

    private fun wyLyric(id: String): OnlineLyric = runCatching {
        val j = WyCrypto.eapiPost("/api/song/lyric", JSONObject().put("id", id.toLongOrNull() ?: 0).put("lv", -1).put("tv", -1).put("kv", -1))
        OnlineLyric(j.optJSONObject("lrc")?.optString("lyric").orEmpty(), j.optJSONObject("tlyric")?.optString("lyric").orEmpty())
    }.getOrDefault(OnlineLyric())

    // ============================== 咪咕 ==============================

    private const val MG_DEVICE_ID = "963B7AA0D21511ED807EE5846EC87D20"
    private const val MG_SIGN_SALT = "6cdc72a439cef99a3418d2a78aa28c73yyapp2d16148780a1dcc7408e06336b98cfd50"
    private const val MG_CHANNEL = "0146921"
    private const val MG_UA = "Mozilla/5.0 (Linux; U; Android 11.0.0; zh-cn; MI 11 Build/OPR1.170623.032) AppleWebKit/534.30 (KHTML, like Gecko) Version/4.0 Mobile Safari/534.30"

    private fun mgSign(keyword: String): Pair<String, String> {
        val time = System.currentTimeMillis().toString()
        return time to WyCrypto.md5(keyword + MG_SIGN_SALT + MG_DEVICE_ID + time)
    }

    private fun mgPic(p: String): String = when {
        p.isBlank() -> ""
        p.startsWith("http") -> p
        else -> "https://d.musicapp.migu.cn$p"
    }

    /** 咪咕图片列表取最大档（imgSizeType 03 > 02 > 01），专辑详情与专辑搜索共用。 */
    private fun mgBestImg(arr: JSONArray?): String {
        val items = (0 until (arr?.length() ?: 0)).mapNotNull { arr?.optJSONObject(it) }
        val best = items.firstOrNull { it.optString("imgSizeType") == "03" }
            ?: items.firstOrNull() ?: return ""
        return mgPic(best.optString("img").ifBlank { best.optString("webpImg") })
    }

    private fun mgSong(it: JSONObject): OnlineSong? {
        val sid = it.optString("songId").trim()
        if (!Regex("^\\d{1,16}$").matches(sid)) return null
        val singers = it.optJSONArray("singerList")?.let { arr ->
            (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.optString("name") }.filter { it.isNotBlank() }.joinToString("、")
        }.orEmpty().ifBlank { it.optString("singer") }
        return OnlineSong("mg", sid, it.optString("songName").ifBlank { it.optString("name", "未知歌曲") },
            singers.ifBlank { "未知歌手" }, it.optString("album"), it.optInt("duration") * 1000L,
            mgPic(it.optString("img3").ifBlank { it.optString("img2") }.ifBlank { it.optString("img1") })
                .ifBlank { mgBestImg(it.optJSONArray("albumImgs")) })
    }

    /** 咪咕业务码必须为 000000，否则保留上游 info 而非把错误响应当空结果。 */
    internal fun mgCheckCode(j: JSONObject): JSONObject {
        if (j.optString("code") != "000000") {
            throw IllegalStateException("咪咕接口失败：${j.optString("info", "未知错误")}")
        }
        return j
    }

    private fun mgSearchRaw(keyword: String, page: Int, size: Int, switch: String): JSONObject {
        val (time, sign) = mgSign(keyword)
        val u = "https://jadeite.migu.cn/music_search/v3/search/searchAll?isCorrect=0&isCopyright=1&searchSwitch=$switch&pageSize=${minOf(size, 50)}&text=${enc(keyword)}&pageNo=$page&sort=0&sid=USS"
        return mgCheckCode(JSONObject(Http.get(u, mapOf("User-Agent" to MG_UA, "uiVersion" to "A_music_3.6.1",
            "deviceId" to MG_DEVICE_ID, "timestamp" to time, "sign" to sign, "channel" to MG_CHANNEL)).body))
    }

    private fun mgSearch(keyword: String, page: Int, size: Int): OnlineSearchPage {
        val sw = enc("{\"song\":1,\"album\":0,\"singer\":0,\"tagSong\":1,\"mvSong\":0,\"bestShow\":1,\"songlist\":0,\"lyricSong\":0}")
        val j = mgSearchRaw(keyword, page, size, sw)
        val groups = j.optJSONObject("songResultData")?.optJSONArray("resultList")
        val seen = HashSet<String>()
        val list = ArrayList<OnlineSong>()
        for (i in 0 until (groups?.length() ?: 0)) {
            val g = groups?.optJSONArray(i) ?: continue
            for (k in 0 until g.length()) {
                val it = g.optJSONObject(k) ?: continue
                val cp = it.optString("copyrightId")
                if (cp.isBlank() || !seen.add(cp)) continue
                mgSong(it)?.let { list.add(it) }
            }
        }
        val total = j.optJSONObject("songResultData")?.optInt("totalCount", 0) ?: 0
        return OnlineSearchPage(list, total, size, page * size < total)
    }

    private fun mgSearchCollections(type: String, keyword: String, page: Int, size: Int): OnlineSearchPage {
        val key = when (type) { "playlist" -> "songlist"; "album" -> "album"; else -> "singer" }
        val sw = enc(JSONObject().apply {
            put("song", 0); put("album", 0); put("singer", 0); put("tagSong", 0)
            put("mvSong", 0); put("bestShow", 0); put("songlist", 0); put("lyricSong", 0)
            put(key, 1)
        }.toString())
        val j = mgSearchRaw(keyword, page, size, sw)
        val data = when (type) {
            "playlist" -> j.optJSONObject("songListResultData")
            "album" -> j.optJSONObject("albumResultData")
            else -> j.optJSONObject("singerResultData")
        }
        val arr = data?.optJSONArray("result")
        val list = (0 until (arr?.length() ?: 0)).mapNotNull { arr?.optJSONObject(it) }.mapNotNull { it ->
            val id = it.optString("id").ifBlank { return@mapNotNull null }
            val pic = when (type) {
                "playlist" -> mgPic(it.optString("musicListPicUrl").ifBlank { it.optString("img") })
                "album" -> mgBestImg(it.optJSONArray("imgItems"))
                else -> {
                    val pics = it.optJSONArray("singerPicUrl")
                    val best = (0 until (pics?.length() ?: 0)).mapNotNull { pics?.optJSONObject(it) }
                        .firstOrNull { p -> p.optString("imgSizeType") == "03" }
                        ?: (0 until (pics?.length() ?: 0)).mapNotNull { pics?.optJSONObject(it) }.firstOrNull()
                    best?.optString("img").orEmpty()
                }
            }
            OnlineCollection("mg", type, id, cleanText(it.optString("name", "未知")), pic,
                cleanText(it.optString(if (type == "album") "singer" else "userName")),
                it.optInt("musicNum", it.optInt("songCount")))
        }
        return OnlineSearchPage(collections = list, total = data?.optInt("totalCount", 0) ?: list.size, size = size)
    }

    private fun mgPlaylistDetail(id: String): Pair<OnlineCollection, List<OnlineSong>> {
        val j = JSONObject(Http.get("https://app.c.nf.migu.cn/MIGUM2.0/v1.0/content/resourceinfo.do?needSimple=00&resourceType=2021&resourceId=$id",
            mapOf("User-Agent" to MG_UA, "Referer" to MG_REFERER)).body)
        if (j.optString("code") != "000000") throw IllegalStateException("咪咕歌单不存在或已下架")
        val r = j.optJSONArray("resource")?.optJSONObject(0) ?: throw IllegalStateException("咪咕歌单不存在")
        val img = r.optJSONObject("imgItem")
        val info = OnlineCollection("mg", "playlist", r.optString("musicListId", id), r.optString("title", "未知歌单"),
            mgPic(img?.optString("img").orEmpty().ifBlank { img?.optString("webpImg").orEmpty() }.ifBlank { r.optString("originalImgUrl") }),
            r.optString("ownerName"), r.optInt("musicNum"))
        val list = ArrayList<OnlineSong>()
        val seen = HashSet<String>()
        // 上游单页实返 50 条（即使请求 pageSize=100），按实际页长 50 与响应 totalCount 判定终止，
        // 避免第一页 arr.length < 100 就停翻导致 125 首歌单只加载 50 首。
        for (page in 1..12) {
            val d = runCatching { mgCheckCode(JSONObject(Http.get("https://app.c.nf.migu.cn/MIGUM3.0/resource/playlist/song/v2.0?pageNo=$page&pageSize=50&playlistId=$id",
                mapOf("User-Agent" to MG_UA, "Referer" to MG_REFERER)).body)) }.getOrNull() ?: break
            val arr = d.optJSONObject("data")?.optJSONArray("songList") ?: break
            if (arr.length() == 0) break
            for (i in 0 until arr.length()) {
                val s = mgSong(arr.optJSONObject(i) ?: continue) ?: continue
                if (seen.add(s.id)) list.add(s)
            }
            val total = d.optJSONObject("data")?.optInt("totalCount", 0) ?: 0
            if (arr.length() < 50 || (total > 0 && list.size >= total)) break
        }
        return info.copy(songCount = info.songCount.takeIf { it > 0 } ?: list.size) to list
    }

    /** 咪咕专辑详情：resourceinfo.do?needSimple=01 返回 songItems 完整曲目（needSimple=00 为空）。 */
    private fun mgAlbumDetail(id: String): Pair<OnlineCollection, List<OnlineSong>> {
        // 咪咕专辑 contentId 为 18 位数字（如 600927015009001083），不能用歌单的 16 位上限校验。
        if (!Regex("^\\d{1,24}$").matches(id)) throw IllegalArgumentException("咪咕专辑 id 非法")
        val j = mgCheckCode(JSONObject(Http.get("https://app.c.nf.migu.cn/MIGUM2.0/v1.0/content/resourceinfo.do?needSimple=01&resourceType=5&resourceId=$id",
            mapOf("User-Agent" to MG_UA, "Referer" to MG_REFERER)).body))
        val r = j.optJSONArray("resource")?.optJSONObject(0) ?: throw IllegalStateException("咪咕专辑不存在或已下架")
        val total = r.optInt("totalCount")
        val info = OnlineCollection("mg", "album", id, cleanText(r.optString("title", "未知专辑")),
            mgBestImg(r.optJSONArray("imgItem")), cleanText(r.optString("singer")), total)
        val arr = r.optJSONArray("songItems")
        val songs = ArrayList<OnlineSong>()
        val seen = HashSet<String>()
        for (i in 0 until (arr?.length() ?: 0)) {
            val s = mgSong(arr?.optJSONObject(i) ?: continue) ?: continue
            if (seen.add(s.id)) songs.add(s)
        }
        return info.copy(songCount = info.songCount.takeIf { it > 0 } ?: songs.size) to songs
    }

    private fun mgListen(id: String): JSONObject {
        val j = JSONObject(Http.get("https://app.c.nf.migu.cn/MIGUM2.0/v2.0/content/listen-url?netType=00&resourceType=2&songId=$id&toneFlag=PQ",
            mapOf("User-Agent" to MG_UA, "channel" to MG_CHANNEL, "Referer" to "https://app.c.nf.migu.cn/")).body)
        if (j.optString("code") != "000000") throw IllegalStateException("咪咕未返回可播放地址（可能版权受限）")
        return j
    }

    private fun mgPlayUrl(id: String): String {
        val url = mgListen(id).optJSONObject("data")?.optString("url").orEmpty()
        if (!url.startsWith("http")) throw IllegalStateException("咪咕未返回可播放地址")
        return url
    }

    private fun mgLyric(id: String): OnlineLyric = runCatching {
        val url = mgListen(id).optJSONObject("data")?.optJSONObject("songItem")?.optString("lrcUrl").orEmpty()
        if (!url.startsWith("http")) return@runCatching OnlineLyric()
        val text = Http.get(url, mapOf("User-Agent" to MG_UA, "Referer" to "https://app.c.nf.migu.cn/")).body
        OnlineLyric(if (text.contains('[')) text else "")
    }.getOrDefault(OnlineLyric())

    // ============================== 酷狗 ==============================

    private fun kgSearch(keyword: String, page: Int, size: Int): OnlineSearchPage {
        val u = "http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=${enc(keyword)}&page=$page&pagesize=$size&showtype=2"
        val j = JSONObject(Http.get(u, mapOf("Referer" to "https://www.kugou.com/")).body)
        val data = j.optJSONObject("data")
        val arr = data?.optJSONArray("info")
        val list = (0 until (arr?.length() ?: 0)).mapNotNull { arr?.optJSONObject(it) }.mapNotNull { it ->
            val hash = it.optString("hash").ifBlank { return@mapNotNull null }
            val rawPic = it.optJSONObject("trans_param")?.optString("union_cover").orEmpty()
            OnlineSong("kg", hash, it.optString("songname").ifBlank { it.optString("songname_original", "未知歌曲") },
                it.optString("singername", "未知歌手"), it.optString("album_name"),
                it.optInt("duration") * 1000L, rawPic.replace("{size}", "240"))
        }
        val total = data?.optInt("total", 0) ?: 0
        return OnlineSearchPage(list, total, size, page * size < total)
    }

    /** 酷狗没有公开歌单广场接口：用真实热歌关键词轮换调用公开搜索，作为酷狗平台内容而非伪造歌单。 */
    private val KG_HOT_KEYWORDS = listOf("热歌", "流行", "经典", "摇滚", "民谣", "电子", "说唱", "抒情")

    fun kgHotSongs(batch: Int, size: Int): List<OnlineSong> {
        val keyword = KG_HOT_KEYWORDS[Math.floorMod(batch, KG_HOT_KEYWORDS.size)]
        val page = 1 + batch / KG_HOT_KEYWORDS.size
        val out = ArrayList<OnlineSong>()
        val seen = HashSet<String>()
        runCatching { kgSearch(keyword, page, size).songs }.getOrDefault(emptyList()).forEach { song ->
            if (seen.add(song.key)) out.add(song)
        }
        return out
    }

    // 酷狗歌词检索必须带 KG-RC / KG-THash / 客户端 UA 且携带 hash 与时长，
    // 否则 lyrics.kugou.com 返回 candidates: []（对齐服务端 lyric-fallback.ts:33）。
    private const val KG_THASH = "expand_search_manager.cpp:852736169:451"
    private val KG_LYRIC_HEADERS = mapOf(
        "KG-RC" to "1", "KG-THash" to KG_THASH,
        "User-Agent" to "KuGou2012-9020-ExpandSearchManager",
        "Referer" to "https://www.kugou.com/",
    )

    private fun kgLyricByHashAndText(hash: String, text: String, durationMs: Long): OnlineLyric = runCatching {
        val dur = (durationMs / 1000).coerceAtLeast(0)
        val su = "https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${enc(text)}&hash=${enc(hash)}" +
            "&timelength=$durationMs&lrctxt=1&duration=$dur"
        val sj = JSONObject(Http.get(su, KG_LYRIC_HEADERS).body)
        val cand = sj.optJSONArray("candidates")?.optJSONObject(0) ?: return@runCatching OnlineLyric()
        val id = cand.optString("id"); val key = cand.optString("accesskey")
        if (id.isBlank() || key.isBlank()) return@runCatching OnlineLyric()
        val dj = JSONObject(Http.get("https://lyrics.kugou.com/download?ver=1&client=pc&id=${enc(id)}&accesskey=${enc(key)}&fmt=lrc&decode=1",
            KG_LYRIC_HEADERS).body)
        var content = dj.optString("content")
        if (content.matches(Regex("[A-Za-z0-9+/=\\r\\n]+")) && content.length % 4 == 0) {
            content = runCatching { String(Base64.getDecoder().decode(content.replace("\n", "")), Charsets.UTF_8) }.getOrDefault(content)
        }
        OnlineLyric(content)
    }.getOrDefault(OnlineLyric())

    private fun kgLyric(hash: String): OnlineLyric = kgLyricByHashAndText(hash, hash, 0)

    /** 按「歌手 + 歌名」先查酷狗 hash，再走 KG-RC 通道取官方推荐歌词。 */
    internal fun kgLyricByText(name: String, singer: String, durationMs: Long): OnlineLyric {
        val q = if (singer.isBlank()) name else "$singer $name"
        val hits = runCatching { kgSearch(q, 1, 6).songs }.getOrDefault(emptyList())
        val hit = hits.firstOrNull { OnlineSong.normalize(it.name, true) == OnlineSong.normalize(name, true) }
            ?: hits.firstOrNull() ?: return OnlineLyric()
        val text = if (singer.isBlank()) hit.name else "$singer - ${hit.name}"
        return kgLyricByHashAndText(hit.id, text, hit.durationMs.takeIf { it > 0 } ?: durationMs)
    }

    // ============================== 汽水（L1 免登录） ==============================

    private val SODA_WEB_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
    private const val SODA_PC_UA = "LunaPC/3.3.0(359450208)"
    private const val SODA_ANDROID_UA = "com.luna.music/100198030 (Linux; U; Android 15)"
    private const val SODA_SEO = "https://beta-luna.douyin.com/luna/h5/seo_track"
    private const val SODA_SUG = "https://api.qishui.com/luna/pc/sug"
    private const val SODA_SHARE_ALBUM = "https://www.qishui.com/share/album"
    private val SODA_TRACK_ID = Regex("^\\d{1,24}$")

    private fun sodaSeo(id: String, timeoutMs: Long = 6000): JSONObject {
        val j = JSONObject(Http.get("$SODA_SEO?track_id=${enc(id)}&device_platform=web",
            mapOf("User-Agent" to SODA_WEB_UA, "X-Requested-With" to "XMLHttpRequest"), timeoutMs = timeoutMs).body)
        // 成功响应不含 status_code（对齐服务端 soda.ts:565 的 Number(j?.status_code ?? 0)）
        if (j.optInt("status_code", 0) != 0) throw IllegalStateException("汽水：曲目不存在或不可用")
        return j
    }

    private fun sodaPic(img: JSONObject?): String {
        val uri = img?.optString("uri").orEmpty().trim()
        val prefix = img?.optString("template_prefix").orEmpty().trim()
        val base = img?.optJSONArray("urls")?.optString(0).orEmpty().trim()
        return when {
            uri.isNotBlank() && prefix.isNotBlank() -> "https://p3-luna.douyinpic.com/img/$uri~$prefix-resize:300:300.jpg"
            uri.isNotBlank() && base.isNotBlank() -> base.trimEnd('/') + "/" + uri
            else -> ""
        }
    }

    /** 汽水 track 实体 → OnlineSong，对齐 server/src/online/soda.ts toItem（过滤仅 VIP 试听曲）。 */
    private fun sodaToSong(t: JSONObject?, fallbackAlbum: String = ""): OnlineSong? {
        if (t == null) return null
        val id = t.optString("id").trim()
        if (!SODA_TRACK_ID.matches(id)) return null
        if (t.optJSONObject("label_info")?.optBoolean("only_vip_playable") == true) return null
        val artists = t.optJSONArray("artists")?.let { arr ->
            (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.mapNotNull { a ->
                a.optString("name").ifBlank { a.optJSONObject("user_info")?.optString("nickname").orEmpty() }
                    .ifBlank { a.optString("nickname") }.trim().takeIf { it.isNotBlank() }
            }
        }.orEmpty()
        val album = t.optJSONObject("album")
        return OnlineSong(
            source = "soda", id = id,
            name = cleanText(t.optString("name", "未知歌曲")),
            singer = artists.joinToString("、").ifBlank { "未知歌手" },
            album = cleanText(album?.optString("name").orEmpty().ifBlank { fallbackAlbum }),
            durationMs = t.optLong("duration"),
            pic = sodaPic(album?.optJSONObject("url_cover")),
        )
    }

    /**
     * 汽水单曲搜索：/luna/search/track 上游恒返回 200 空 body，搜索完全依赖免签名 sug 联想。
     * 免登录态下 sug 的 track 实体多数为 only_vip_playable（仅试听），按「仅免费整曲」策略
     * 过滤后必须继续消费同一 sug 响应里已给出的 album / playlist 实体与歌手联想扩展，
     * 否则「周杰伦 / 陈奕迅 / 五月天」等歌手名会静默返回 0 条。
     * 通道按相关性顺序：sug track → sug album 分享页 → 歌手联想扩展 → sug playlist 多页。
     */
    private fun sodaSearch(keyword: String, page: Int, size: Int): OnlineSearchPage {
        val n = size.coerceIn(1, 30)
        val direct = runCatching {
            val u = "https://api.qishui.com/luna/search/track?device_platform=android&os=android&ssmix=a&aid=386088" +
                "&app_name=luna&version_code=100198030&q=${enc(keyword)}&cursor=${(page - 1) * n}&count=$n"
            val j = JSONObject(Http.get(u, mapOf("User-Agent" to SODA_ANDROID_UA), timeoutMs = 6000).body)
            val g = j.optJSONArray("result_groups")?.optJSONObject(0)
            val arr = g?.optJSONArray("data")
            val list = (0 until (arr?.length() ?: 0)).mapNotNull { i ->
                sodaToSong(arr?.optJSONObject(i)?.optJSONObject("entity")?.optJSONObject("track"))
            }
            val more = g?.optBoolean("has_more") == true
            list to more
        }.getOrNull()
        if (direct != null && direct.first.isNotEmpty()) {
            val more = direct.second
            return OnlineSearchPage(direct.first, (page - 1) * n + direct.first.size + if (more) n else 0, n, more)
        }
        if (page > 1) return OnlineSearchPage()

        val out = ArrayList<OnlineSong>()
        val seen = HashSet<String>()
        fun add(list: List<OnlineSong>) {
            for (s in list) {
                if (seen.add(s.id) && out.size < n) out.add(s)
            }
        }

        val sug = sodaSug(keyword)
        val sugTracks = sodaSugIds(sug, "track")
        // 1) 直达联想曲目（相关性最高；sodaToSong 已过滤 VIP 试听曲）
        add(sodaEnrichTrackIds(sugTracks.take(n)))

        // 2) 直达结果为空时，展开 sug 专辑分享页（如「周杰伦」sug 含「彩虹（周杰伦）」等专辑）
        if (out.isEmpty()) add(sodaAlbumSongs(sodaSugIds(sug, "album").take(3)))

        // 3) 歌手名关键词：直达联想为空时，用「<歌手> 热门歌曲 / 歌」召回该歌手的歌曲联想
        if (out.isEmpty() && sodaSugIds(sug, "artist").isNotEmpty()) {
            val extra = (sodaSugIds(sodaSug("$keyword 热门歌曲"), "track") +
                sodaSugIds(sodaSug("$keyword 歌"), "track"))
                .distinct().minus(sugTracks.toSet()).take(n)
            add(sodaEnrichTrackIds(extra))
        }

        // 4) 免费整曲仍不足 3 首时，展开 sug 歌单多页补免费曲（相关性最弱，放最后）
        if (out.size < 3) {
            val plIds = sodaSugIds(sug, "playlist").take(6)
            val pool = Executors.newFixedThreadPool(minOf(4, plIds.size))
            try {
                val tasks = plIds.map { id ->
                    pool.submit(Callable { runCatching { sodaPlaylistDetail(id, 3).second }.getOrDefault(emptyList()) })
                }
                for (t in tasks) {
                    add(runCatching { t.get(7000, TimeUnit.MILLISECONDS) }.getOrDefault(emptyList()))
                    if (out.size >= n) break
                }
            } finally {
                pool.shutdownNow()
            }
        }
        return OnlineSearchPage(out, out.size, n, false)
    }

    private fun sodaSugOnce(keyword: String): JSONObject? = runCatching {
        val u = "$SODA_SUG?q=${enc(keyword)}&sug_scene=main&sug_search_id=${UUID.randomUUID()}"
        val j = JSONObject(Http.get(u, mapOf("User-Agent" to SODA_PC_UA, "Referer" to "https://www.qishui.com/"), timeoutMs = 6000).body)
        if ((j.optJSONArray("sugs")?.length() ?: 0) == 0) null else j
    }.getOrNull()

    /** 联想通道是汽水唯一存活的搜索入口，单次超时/抖动重试一次，避免偶发 0 条。 */
    private fun sodaSug(keyword: String): JSONObject? = sodaSugOnce(keyword) ?: sodaSugOnce(keyword)

    /** sug 联想实体的 id 抽取（对齐服务端 soda.ts:sugEntities，按 content_type 过滤并去重）。 */
    internal fun sodaSugIds(j: JSONObject?, type: String): List<String> {
        val arr = j?.optJSONArray("sugs") ?: return emptyList()
        val out = LinkedHashSet<String>()
        for (i in 0 until arr.length()) {
            val s = arr.optJSONObject(i) ?: continue
            if (s.optString("content_type") != type) continue
            val id = s.optJSONObject("entity")?.optJSONObject(type)?.optString("id").orEmpty().trim()
            if (SODA_TRACK_ID.matches(id)) out.add(id)
        }
        return out.toList()
    }

    /** 并发用 seo_track 补全联想曲目 id，保留免费整曲（sodaToSong 过滤 VIP 试听曲）。 */
    private fun sodaEnrichTrackIds(ids: List<String>, timeoutMs: Long = 5000): List<OnlineSong> {
        if (ids.isEmpty()) return emptyList()
        val once = sodaEnrichTrackIdsOnce(ids, timeoutMs)
        return if (once.isNotEmpty()) once else sodaEnrichTrackIdsOnce(ids, timeoutMs)
    }

    private fun sodaEnrichTrackIdsOnce(ids: List<String>, timeoutMs: Long): List<OnlineSong> {
        val pool = Executors.newFixedThreadPool(minOf(4, ids.size))
        try {
            val tasks = ids.map { id ->
                pool.submit(Callable {
                    runCatching { sodaToSong(sodaSeo(id, timeoutMs).optJSONObject("seo_track")?.optJSONObject("track")) }.getOrNull()
                })
            }
            return tasks.mapNotNull { runCatching { it.get(timeoutMs + 1000, TimeUnit.MILLISECONDS) }.getOrNull() }
        } finally {
            pool.shutdownNow()
        }
    }

    private fun sodaBestPlayInfo(list: JSONArray?): JSONObject? {
        var best: JSONObject? = null
        for (i in 0 until (list?.length() ?: 0)) {
            val it = list?.optJSONObject(i) ?: continue
            val url = it.optString("MainPlayUrl").ifBlank { it.optString("main_play_url") }
                .ifBlank { it.optString("BackupPlayUrl") }.ifBlank { it.optString("backup_play_url") }
            if (url.isBlank()) continue
            if (best == null) { best = it; continue }
            val a = it.optDouble("Duration", it.optDouble("duration", 0.0))
            val b = best.optDouble("Duration", best.optDouble("duration", 0.0))
            if (a > b) best = it
        }
        return best
    }

    private fun sodaPlayUrl(id: String): String {
        val seo = sodaSeo(id)
        val info = sodaBestPlayInfo(seo.optJSONObject("seo_track")?.optJSONObject("track")
            ?.optJSONObject("audio_info")?.optJSONArray("play_info_list"))
            ?: seo.optJSONObject("track_player")?.optString("url_player_info")?.takeIf { it.startsWith("http") }
                ?.let { p -> runCatching { sodaBestPlayInfo(JSONObject(Http.get(p, mapOf("User-Agent" to SODA_WEB_UA, "Referer" to SODA_REFERER)).body).optJSONObject("Result")?.optJSONObject("Data")?.optJSONArray("PlayInfoList")) }.getOrNull() }
        val url = info?.optString("MainPlayUrl").orEmpty().ifBlank { info?.optString("main_play_url").orEmpty() }
            .ifBlank { info?.optString("BackupPlayUrl").orEmpty() }
        if (!url.startsWith("http")) throw IllegalStateException("汽水未返回可播放地址（可能版权受限）")
        return url
    }

    /**
     * 汽水私有歌词行格式 `[起始ms,持续ms]<词级时间>文本` → 标准 LRC `[mm:ss.cs]文本`。
     * 不转换时播放器 LyricHelper.timeOf 无法识别，汽水歌词永远为空（对齐服务端 soda.ts:toLrc）。
     */
    internal fun sodaToLrc(raw: String): String {
        val out = ArrayList<String>()
        for (line in raw.split('\n')) {
            val s = line.trim()
            val m = Regex("^\\[(\\d+),(\\d+)\\](.*)$").find(s) ?: continue
            val start = m.groupValues[1].toLongOrNull() ?: 0
            val text = cleanText(m.groupValues[3].replace(Regex("<[^>]*>"), ""))
            if (text.isBlank()) continue
            val mm = "%02d".format(start / 60000)
            val ss = "%02d".format((start % 60000) / 1000)
            val cs = "%02d".format((start % 1000) / 10)
            out.add("[$mm:$ss.$cs]$text")
        }
        return out.joinToString("\n")
    }

    private fun sodaLyric(id: String): OnlineLyric = runCatching {
        val seo = sodaSeo(id)
        val raw = seo.optJSONObject("seo_track")?.optJSONObject("lyric")?.optString("content").orEmpty()
            .ifBlank { seo.optJSONObject("lyric")?.optString("content").orEmpty() }
        OnlineLyric(sodaToLrc(raw))
    }.getOrDefault(OnlineLyric())

    /** 汽水歌单搜索：先按真实 result_groups 结构解析，上游 empty_search 时走 sug → playlist/detail 补全（对齐服务端 soda.ts）。 */
    private fun sodaSearchPlaylists(keyword: String, page: Int, size: Int): OnlineSearchPage {
        val direct = runCatching {
            val u = "https://api.qishui.com/luna/search/playlist?device_platform=android&os=android&ssmix=a&aid=386088&app_name=luna&version_code=100198030&q=${enc(keyword)}&cursor=${(page - 1) * size}&count=$size"
            val j = JSONObject(Http.get(u, mapOf("User-Agent" to SODA_ANDROID_UA)).body)
            if (j.optJSONObject("extra")?.optInt("empty_search", 0) == 1) return@runCatching emptyList()
            val arr = j.optJSONArray("result_groups")?.optJSONObject(0)?.optJSONArray("data") ?: return@runCatching emptyList()
            (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.optJSONObject("entity")?.optJSONObject("playlist") }.mapNotNull { pl ->
                val id = pl.optString("id").trim()
                if (!SODA_TRACK_ID.matches(id)) return@mapNotNull null
                OnlineCollection("soda", "playlist", id,
                    cleanText(pl.optString("title").ifBlank { pl.optString("public_title", "未知歌单") }),
                    sodaPic(pl.optJSONObject("url_cover")),
                    cleanText(pl.optJSONObject("owner")?.optString("public_name").orEmpty()
                        .ifBlank { pl.optJSONObject("owner")?.optString("nickname").orEmpty() }),
                    pl.optInt("count_tracks"))
            }
        }.getOrNull()
        if (!direct.isNullOrEmpty()) return OnlineSearchPage(collections = direct, total = direct.size, size = size)
        if (page > 1) return OnlineSearchPage()
        val ids = sodaSugPlaylistIds(keyword).take(size)
        val list = ids.mapNotNull { id -> runCatching { sodaPlaylistDetail(id, 1).first }.getOrNull() }
        return OnlineSearchPage(collections = list, total = list.size, size = size)
    }

    private fun sodaSugPlaylistIds(keyword: String): List<String> = sodaSugIds(sodaSug(keyword), "playlist")

    /** 汽水歌单详情：playlist 在响应根键，曲目在 media_resources[].entity.track_wrapper.track（对齐服务端 soda.ts）。 */
    private fun sodaPlaylistDetail(id: String, maxPages: Int = 8): Pair<OnlineCollection, List<OnlineSong>> {
        if (!SODA_TRACK_ID.matches(id)) throw IllegalStateException("汽水歌单 id 非法")
        val songs = ArrayList<OnlineSong>()
        val seen = HashSet<String>()
        var info: OnlineCollection? = null
        var cursor = ""
        val now = System.currentTimeMillis()
        for (page in 0 until maxPages) {
            val u = "https://api.qishui.com/luna/pc/playlist/detail?aid=386088&app_name=luna_pc&device_id=$now&iid=${now + 1}" +
                "&version_name=3.3.0&playlist_id=$id&cursor=${enc(cursor)}&count=50"
            val j = JSONObject(Http.get(u, mapOf("User-Agent" to SODA_PC_UA,
                "x-luna-background-type" to "foreground", "x-luna-is-background-req" to "0"), timeoutMs = 12000).body)
            if (page == 0) {
                val p = j.optJSONObject("playlist") ?: throw IllegalStateException("汽水歌单不存在或已下架")
                val owner = p.optJSONObject("owner")
                info = OnlineCollection("soda", "playlist", p.optString("id", id),
                    cleanText(p.optString("title").ifBlank { p.optString("public_title", "未知歌单") }),
                    sodaPic(p.optJSONObject("url_cover")),
                    cleanText(owner?.optString("public_name").orEmpty().ifBlank { owner?.optString("nickname").orEmpty() }),
                    p.optInt("count_tracks"))
            }
            val arr = j.optJSONArray("media_resources") ?: break
            for (i in 0 until arr.length()) {
                val r = arr.optJSONObject(i) ?: continue
                if (r.optString("type").isNotBlank() && r.optString("type") != "track") continue
                val t = r.optJSONObject("entity")?.optJSONObject("track_wrapper")?.optJSONObject("track")
                val s = sodaToSong(t) ?: continue
                if (seen.add(s.id)) songs.add(s)
            }
            if (j.optBoolean("has_more") != true) break
            val next = j.optString("next_cursor").trim()
            if (next.isBlank() || next == cursor) break
            cursor = next
        }
        return (info ?: throw IllegalStateException("汽水歌单不存在或已下架")) to songs
    }

    /** 提取汽水分享页 `_ROUTER_DATA` 的平衡 JSON（对齐服务端 soda.ts:extractRouterData）。 */
    internal fun sodaShareRouterData(html: String): JSONObject? {
        val marker = html.indexOf("_ROUTER_DATA")
        if (marker < 0) return null
        val start = html.indexOf('{', marker + "_ROUTER_DATA".length)
        if (start < 0) return null
        var depth = 0
        var inStr = false
        var esc = false
        for (i in start until html.length) {
            val c = html[i]
            if (inStr) {
                if (esc) esc = false
                else if (c == '\\') esc = true
                else if (c == '"') inStr = false
                continue
            }
            when (c) {
                '"' -> inStr = true
                '{' -> depth++
                '}' -> {
                    depth--
                    if (depth == 0) return runCatching { JSONObject(html.substring(start, i + 1)) }.getOrNull()
                }
            }
        }
        return null
    }

    /** 汽水专辑分享页曲目（SSR `_ROUTER_DATA.loaderData.album_page.trackList`），用于 sug album 实体补全。 */
    private fun sodaAlbumSongs(ids: List<String>): List<OnlineSong> {
        if (ids.isEmpty()) return emptyList()
        val pool = Executors.newFixedThreadPool(minOf(3, ids.size))
        try {
            val tasks = ids.map { id ->
                pool.submit(Callable {
                    runCatching {
                        val html = Http.get("$SODA_SHARE_ALBUM?album_id=$id",
                            mapOf("User-Agent" to SODA_WEB_UA, "Referer" to "https://music.douyin.com/"), timeoutMs = 8000).body
                        val arr = sodaShareRouterData(html)?.optJSONObject("loaderData")
                            ?.optJSONObject("album_page")?.optJSONArray("trackList") ?: return@Callable emptyList()
                        (0 until arr.length()).mapNotNull { sodaToSong(arr.optJSONObject(it)) }
                    }.getOrDefault(emptyList())
                })
            }
            return tasks.flatMap { runCatching { it.get(9000, TimeUnit.MILLISECONDS) }.getOrDefault(emptyList()) }
        } finally {
            pool.shutdownNow()
        }
    }

    /** 汽水 discover/mix 真实歌单通道（POST，免签名；对齐服务端 soda.ts:938）。 */
    private fun sodaDiscoverMixPlaylists(subQueueType: String): List<OnlineCollection> {
        val qs = "device_platform=android&os=android&ssmix=a&aid=386088&app_name=luna&version_code=100198030" +
            "&version_name=19.8.0&device_id=2204957404565290&iid=2204957404569386"
        val body = if (subQueueType.isBlank()) "{}" else JSONObject().put("sub_queue_type", subQueueType).toString()
        val j = JSONObject(Http.request("https://api.qishui.com/luna/discover/mix?$qs", "POST",
            mapOf("User-Agent" to SODA_ANDROID_UA, "Content-Type" to "application/json"), body, timeoutMs = 12000).body)
        val blocks = j.optJSONArray("inner_block") ?: return emptyList()
        val out = ArrayList<OnlineCollection>()
        val seen = HashSet<String>()
        for (i in 0 until blocks.length()) {
            val b = blocks.optJSONObject(i) ?: continue
            val arr = b.optJSONArray("resources") ?: continue
            for (k in 0 until arr.length()) {
                val r = arr.optJSONObject(k) ?: continue
                if (r.optString("type").isNotBlank() && r.optString("type") != "playlist") continue
                val pl = r.optJSONObject("entity")?.optJSONObject("playlist") ?: continue
                val id = pl.optString("id").trim()
                if (!SODA_TRACK_ID.matches(id) || !seen.add(id)) continue
                val owner = pl.optJSONObject("owner")
                out.add(OnlineCollection("soda", "playlist", id,
                    cleanText(pl.optString("title").ifBlank { pl.optString("public_title", "未知歌单") }),
                    sodaPic(pl.optJSONObject("url_cover")),
                    cleanText(owner?.optString("nickname").orEmpty().ifBlank { owner?.optString("public_name").orEmpty() }),
                    pl.optInt("count_tracks")))
            }
        }
        return out
    }

    // ============================== 工具 ==============================

    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")
    private fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }
}

/** 网易云 eapi / weapi 加密通道，算法与 server/src/online/wy.ts 一致。 */
object WyCrypto {
    private const val EAPI_KEY = "e82ckenh8dichen8"
    private const val PRESET_KEY = "0CoJUm6Qyw8W8jud"
    private const val IV = "0102030405060708"
    private const val BASE62 = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
    private const val PUB_KEY_B64 = "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDgtQn2JZ34ZC28NWYpAUd98iZ37BUrX/aKzmFbt7clFSs6sXqHauqKWqdtLkF2KexO40H1YTX8z2lSgBBOAxLsvaklV8k4cBFK9snQXE9/DDaFt6Rr7iVZMldczhC0JNgTz+SHXT6CBHuX3e9SdB1Ua44oncaTWz7OBGLbCiK45wIDAQAB"

    private val EAPI_HOST = "https://interface.music.163.com/eapi/batch"
    private val WY_HEADERS = mapOf(
        "User-Agent" to Http.UA,
        "Content-Type" to "application/x-www-form-urlencoded",
        "Origin" to "https://music.163.com",
        "Referer" to "https://music.163.com/",
    )

    fun md5(s: String): String = MessageDigest.getInstance("MD5").digest(s.toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it) }

    fun eapiParams(path: String, obj: JSONObject): String {
        val text = obj.toString()
        val digest = md5("nobody${path}use${text}md5forencrypt")
        val data = "$path-36cd479b6b5-$text-36cd479b6b5-$digest"
        return aesEcb(data, EAPI_KEY).joinToString("") { "%02X".format(it) }
    }

    fun eapiPost(path: String, data: JSONObject): JSONObject {
        val body = "params=" + java.net.URLEncoder.encode(eapiParams(path, data), "UTF-8")
        val resp = Http.post(EAPI_HOST, body, WY_HEADERS)
        return JSONObject(resp.body).also {
            if (it.optInt("code", 200) != 200) throw IllegalStateException("网易接口 code=" + it.optInt("code"))
        }
    }

    fun weapiPost(path: String, data: JSONObject): JSONObject {
        val text = data.toString()
        val secret = ByteArray(16) { BASE62[Random.nextInt(BASE62.length)].code.toByte() }
        val first = aesCbcBase64(text, PRESET_KEY.toByteArray(Charsets.UTF_8))
        val params = aesCbcBase64(first, secret)
        val padded = ByteArray(128 - secret.size) + secret.reversedArray()
        val pub = KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(Base64.getDecoder().decode(PUB_KEY_B64)))
        val encKey = Cipher.getInstance("RSA/ECB/NoPadding").run {
            init(Cipher.ENCRYPT_MODE, pub)
            doFinal(padded).joinToString("") { "%02x".format(it) }
        }
        val body = "params=" + java.net.URLEncoder.encode(params, "UTF-8") + "&encSecKey=" + encKey
        return JSONObject(Http.post("https://music.163.com$path", body, WY_HEADERS).body).also {
            if (it.optInt("code", 200) != 200) throw IllegalStateException("网易接口 code=" + it.optInt("code"))
        }
    }

    private fun aesEcb(s: String, key: String): ByteArray =
        Cipher.getInstance("AES/ECB/PKCS5Padding").run {
            init(Cipher.ENCRYPT_MODE, SecretKeySpec(key.toByteArray(Charsets.UTF_8), "AES"))
            doFinal(s.toByteArray(Charsets.UTF_8))
        }

    private fun aesCbcBase64(s: String, key: ByteArray): String =
        Cipher.getInstance("AES/CBC/PKCS5Padding").run {
            init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), IvParameterSpec(IV.toByteArray(Charsets.UTF_8)))
            String(Base64.getEncoder().encode(doFinal(s.toByteArray(Charsets.UTF_8))), Charsets.US_ASCII)
        }
}
