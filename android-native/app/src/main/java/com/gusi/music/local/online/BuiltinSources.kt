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
        SourceDef("kw", "酷我音乐", listOf("search", "albums", "playlists", "artists", "playlist-detail")),
        SourceDef("wy", "网易云音乐", listOf("search", "albums", "playlists", "artists", "boards", "playlist-detail", "rec-playlists", "lyric")),
        SourceDef("mg", "咪咕音乐", listOf("search", "playlists", "artists", "playlist-detail", "lyric")),
        SourceDef("kg", "酷狗音乐", listOf("search", "lyric")),
        SourceDef("soda", "汽水音乐", listOf("search", "playlists", "lyric")),
    )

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

    /** 展开专辑/歌单详情；返回 null 表示该源不支持此类型 */
    fun collectionDetail(source: String, type: String, id: String): Pair<OnlineCollection, List<OnlineSong>>? {
        if (type == "artist") return null
        return when (source) {
            "kw" -> if (type == "playlist") kwPlaylistDetail(id) else null
            "wy" -> if (type == "playlist") wyPlaylistDetail(id) else null
            "mg" -> if (type == "playlist") mgPlaylistDetail(id) else null
            "soda" -> if (type == "playlist") sodaPlaylistDetail(id) else null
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
        "wy" -> wyLyric(id)
        "mg" -> mgLyric(id)
        "kg" -> kgLyric(id)
        "soda" -> sodaLyric(id)
        else -> OnlineLyric()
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

    fun recPlaylists(source: String, limit: Int): List<OnlineCollection> {
        if (source == "wy") {
            val j = WyCrypto.weapiPost("/weapi/personalized/playlist", JSONObject().put("limit", limit).put("n", limit).put("total", true))
            val arr = j.optJSONArray("result") ?: return emptyList()
            return (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.mapNotNull { p ->
                val id = p.optString("id").ifBlank { return@mapNotNull null }
                OnlineCollection("wy", "playlist", id, p.optString("name", "未知歌单"),
                    p.optString("picUrl"), p.optJSONObject("creator")?.optString("nickname").orEmpty(), p.optInt("trackCount"))
            }
        }
        // 其它源无公开推荐端点，用热门歌单标签拼接（与 server/src/online/plaza.ts 一致）
        val kw = runCatching { kwSearchCollections("playlist", "热门 歌单", 1, limit) }.getOrNull()
        return kw?.collections.orEmpty().map { it.copy(source = source) }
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
        val mg = Regex("music\\.migu\\.cn/v3/music/(playlist|album)/(\\d{1,16})", RegexOption.IGNORE_CASE).find(url)
        if (mg != null) {
            return collectionDetail("mg", mg.groupValues[1], mg.groupValues[2]) ?: throw IllegalStateException("该平台暂不支持导入此类型")
        }
        throw IllegalArgumentException("无法识别的分享链接（支持网易云/酷我/咪咕歌单或专辑链接）")
    }

    // ============================== 酷我 ==============================

    private val KW_SINGLE_RE = Regex("('(?=(,\\s*')))|('(?=:))|((?<=([:,]\\s*))')|((?<=\\{)')|('(?=}))")

    fun kwParseJson(text: String): JSONObject {
        val start = text.indexOf('{')
        if (start < 0) throw IllegalStateException("酷我接口响应格式异常")
        if (text.substring(0, start).contains("404")) throw IllegalStateException("酷我接口 404")
        return JSONObject(text.substring(start).replace(KW_SINGLE_RE, "\""))
    }

    private fun kwClean(raw: Any?): String {
        var s = raw?.toString().orEmpty()
        s = s.replace(Regex("\\\\+u([0-9a-fA-F]{4})")) { m -> m.groupValues[1].toInt(16).toChar().toString() }
        s = s.replace(Regex("\\\\([&,'\"、])"), "$1")
        return s.replace(Regex("\\s+"), " ").trim()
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
                pic.startsWith("http") -> pic
                ft == "artist" -> base + pic.replaceFirst(Regex("^120/"), "240/")
                else -> pic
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
        for (pn in 0 until 3) {
            val u = "http://nplserver.kuwo.cn/pl.svc?op=getlistinfo&pid=$id&pn=$pn&rn=100&encode=utf8&keyset=pl2012&identity=kuwo&pcmp4=1&vipver=MUSIC_9.1.1.2&newver=1"
            val j = JSONObject(Http.get(u, mapOf("Referer" to KW_REFERER)).body)
            if (j.optString("result") != "ok") throw IllegalStateException("酷我歌单不存在或已下架")
            total = j.optInt("total")
            if (info == null) info = OnlineCollection("kw", "playlist", j.optString("id", id),
                kwClean(j.opt("title") ?: "未知歌单"), j.optString("pic"), kwClean(j.opt("uname") ?: ""), total)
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

    private fun wySong(s: JSONObject): OnlineSong = OnlineSong("wy", s.optString("id"),
        s.optString("name", "未知歌曲"), wyJoinSingers(s.optJSONArray("ar") ?: s.optJSONArray("artists")),
        s.optJSONObject("album")?.optString("name").orEmpty(),
        s.optLong("dt", s.optLong("duration")),
        s.optJSONObject("album")?.optString("picUrl").orEmpty().let { if (it.startsWith("http")) it else "" })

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

    private fun wySearchCollections(type: String, keyword: String, page: Int, size: Int): OnlineSearchPage {
        val t = when (type) { "album" -> 10; "playlist" -> 1000; else -> 100 }
        val u = "https://music.163.com/api/search/get/web?s=${enc(keyword)}&type=$t&limit=$size&offset=${size * (page - 1)}"
        val j = JSONObject(Http.get(u, mapOf("Referer" to WY_REFERER)).body).optJSONObject("result")
        val key = when (type) { "album" -> "albums"; "playlist" -> "playlists"; else -> "artists" }
        val arr = j?.optJSONArray(key)
        val list = (0 until (arr?.length() ?: 0)).mapNotNull { arr?.optJSONObject(it) }.mapNotNull { it ->
            val id = it.optString("id").ifBlank { return@mapNotNull null }
            val pic = it.optString("picUrl").ifBlank { it.optString("coverImgUrl") }
            OnlineCollection("wy", type, id, it.optString("name", "未知"),
                if (pic.startsWith("http")) pic else "",
                it.optString("creator").ifBlank { it.optJSONObject("creator")?.optString("nickname").orEmpty() }
                    .ifBlank { it.optJSONArray("alias")?.optString(0).orEmpty() },
                it.optInt("size", it.optInt("trackCount", it.optInt("musicSize"))))
        }
        val total = j?.optInt(when (type) { "album" -> "albumCount"; "playlist" -> "playlistCount"; else -> "artistCount" }, 0) ?: list.size
        return OnlineSearchPage(collections = list, total = total, size = size)
    }

    private fun wyPlaylistDetail(id: String): Pair<OnlineCollection, List<OnlineSong>> {
        val j = JSONObject(Http.post("https://music.163.com/api/v6/playlist/detail?id=$id&n=1000&s=8", "",
            mapOf("Referer" to WY_REFERER, "Content-Type" to "application/x-www-form-urlencoded")).body)
        val pl = j.optJSONObject("playlist") ?: throw IllegalStateException("歌单不存在或已被删除")
        val ids = pl.optJSONArray("trackIds")?.let { arr ->
            (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.optLong("id") }.filter { it > 0 }
        }.orEmpty()
        val list = ArrayList<OnlineSong>()
        for (i in ids.indices step 100) {
            val batch = ids.subList(i, minOf(i + 100, ids.size))
            val c = batch.joinToString(",", "[", "]") { "{\"id\":$it}" }
            val d = WyCrypto.eapiPost("/api/song/detail", JSONObject().put("ids", batch.joinToString(",", "[", "]")).put("c", c))
            val songs = d.optJSONArray("songs") ?: continue
            for (k in 0 until songs.length()) songs.optJSONObject(k)?.let { list.add(wySong(it)) }
        }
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

    private fun mgSong(it: JSONObject): OnlineSong? {
        val sid = it.optString("songId").trim()
        if (!Regex("^\\d{1,16}$").matches(sid)) return null
        val singers = it.optJSONArray("singerList")?.let { arr ->
            (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.optString("name") }.filter { it.isNotBlank() }.joinToString("、")
        }.orEmpty()
        return OnlineSong("mg", sid, it.optString("songName").ifBlank { it.optString("name", "未知歌曲") },
            singers.ifBlank { "未知歌手" }, it.optString("album"), it.optInt("duration") * 1000L,
            mgPic(it.optString("img3").ifBlank { it.optString("img2") }.ifBlank { it.optString("img1") }))
    }

    private fun mgSearchRaw(keyword: String, page: Int, size: Int, switch: String): JSONObject {
        val (time, sign) = mgSign(keyword)
        val u = "https://jadeite.migu.cn/music_search/v3/search/searchAll?isCorrect=0&isCopyright=1&searchSwitch=$switch&pageSize=${minOf(size, 50)}&text=${enc(keyword)}&pageNo=$page&sort=0&sid=USS"
        return JSONObject(Http.get(u, mapOf("User-Agent" to MG_UA, "uiVersion" to "A_music_3.6.1",
            "deviceId" to MG_DEVICE_ID, "timestamp" to time, "sign" to sign, "channel" to MG_CHANNEL)).body)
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
        val key = if (type == "playlist") "songlist" else "singer"
        val sw = enc("{\"song\":0,\"album\":0,\"singer\":0,\"tagSong\":0,\"mvSong\":0,\"bestShow\":0,\"songlist\":0,\"lyricSong\":0,\"$key\":1}")
        val j = mgSearchRaw(keyword, page, size, sw)
        val arr = if (type == "playlist") j.optJSONObject("songListResultData")?.optJSONArray("result")
        else j.optJSONObject("singerResultData")?.optJSONArray("result")
        val list = (0 until (arr?.length() ?: 0)).mapNotNull { arr?.optJSONObject(it) }.mapNotNull { it ->
            val id = it.optString("id").ifBlank { return@mapNotNull null }
            val pic = if (type == "playlist") mgPic(it.optString("musicListPicUrl").ifBlank { it.optString("img") })
            else {
                val pics = it.optJSONArray("singerPicUrl")
                val best = (0 until (pics?.length() ?: 0)).mapNotNull { pics?.optJSONObject(it) }
                    .firstOrNull { it.optString("imgSizeType") == "03" }
                    ?: (0 until (pics?.length() ?: 0)).mapNotNull { pics?.optJSONObject(it) }.firstOrNull()
                best?.optString("img").orEmpty()
            }
            OnlineCollection("mg", type, id, it.optString("name", "未知"), pic,
                it.optString("userName"), it.optInt("musicNum", it.optInt("songCount")))
        }
        val data = if (type == "playlist") j.optJSONObject("songListResultData") else j.optJSONObject("singerResultData")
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
        for (page in 1..6) {
            val d = runCatching { JSONObject(Http.get("https://app.c.nf.migu.cn/MIGUM3.0/resource/playlist/song/v2.0?pageNo=$page&pageSize=100&playlistId=$id",
                mapOf("User-Agent" to MG_UA, "Referer" to MG_REFERER)).body) }.getOrNull() ?: break
            if (d.optString("code") != "000000") break
            val arr = d.optJSONObject("data")?.optJSONArray("songList") ?: break
            if (arr.length() == 0) break
            for (i in 0 until arr.length()) {
                val s = mgSong(arr.optJSONObject(i) ?: continue) ?: continue
                if (seen.add(s.id)) list.add(s)
            }
            val total = d.optJSONObject("data")?.optInt("totalCount", 0) ?: 0
            if (arr.length() < 100 || (total > 0 && list.size >= total)) break
        }
        return info.copy(songCount = info.songCount.takeIf { it > 0 } ?: list.size) to list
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

    private fun kgLyric(hash: String): OnlineLyric = runCatching {
        val sj = JSONObject(Http.get("https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${enc(hash)}&duration=0&lrctxt=1",
            mapOf("Referer" to "https://www.kugou.com/")).body)
        val cand = sj.optJSONArray("candidates")?.optJSONObject(0) ?: return@runCatching OnlineLyric()
        val id = cand.optString("id"); val key = cand.optString("accesskey")
        if (id.isBlank() || key.isBlank()) return@runCatching OnlineLyric()
        val dj = JSONObject(Http.get("https://lyrics.kugou.com/download?ver=1&client=pc&id=${enc(id)}&accesskey=${enc(key)}&fmt=lrc&decode=1",
            mapOf("Referer" to "https://www.kugou.com/")).body)
        var content = dj.optString("content")
        if (content.matches(Regex("[A-Za-z0-9+/=\\r\\n]+")) && content.length % 4 == 0) {
            content = runCatching { String(Base64.getDecoder().decode(content.replace("\n", "")), Charsets.UTF_8) }.getOrDefault(content)
        }
        OnlineLyric(content)
    }.getOrDefault(OnlineLyric())

    // ============================== 汽水（L1 免登录） ==============================

    private val SODA_WEB_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
    private const val SODA_PC_UA = "LunaPC/3.3.0(359450208)"
    private const val SODA_ANDROID_UA = "com.luna.music/100198030 (Linux; U; Android 15)"
    private const val SODA_SEO = "https://beta-luna.douyin.com/luna/h5/seo_track"
    private const val SODA_SUG = "https://api.qishui.com/luna/pc/sug"
    private val SODA_TRACK_ID = Regex("^\\d{1,24}$")

    private fun sodaSeo(id: String, timeoutMs: Long = 6000): JSONObject {
        val j = JSONObject(Http.get("$SODA_SEO?track_id=${enc(id)}&device_platform=web",
            mapOf("User-Agent" to SODA_WEB_UA, "X-Requested-With" to "XMLHttpRequest"), timeoutMs = timeoutMs).body)
        if (j.optInt("status_code", -1) != 0) throw IllegalStateException("汽水：曲目不存在或不可用")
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
            name = t.optString("name", "未知歌曲"),
            singer = artists.joinToString("、").ifBlank { "未知歌手" },
            album = album?.optString("name").orEmpty().ifBlank { fallbackAlbum },
            durationMs = t.optLong("duration"),
            pic = sodaPic(album?.optJSONObject("url_cover")),
        )
    }

    /**
     * 汽水单曲搜索：/luna/search/track 上游失效时自动走 /luna/pc/sug 取 id + seo_track 并发补全，
     * 与网页端 soda.ts 兜底同源，使 FM 汽水优先与全源搜索都能恢复。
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
        val ids = sodaSugTrackIds(keyword).take(n)
        if (ids.isEmpty()) return OnlineSearchPage()
        val pool = Executors.newFixedThreadPool(minOf(4, ids.size))
        try {
            val tasks = ids.map { id ->
                pool.submit(Callable {
                    runCatching { sodaToSong(sodaSeo(id, 5000).optJSONObject("seo_track")?.optJSONObject("track")) }.getOrNull()
                })
            }
            val list = tasks.mapNotNull { runCatching { it.get(6000, TimeUnit.MILLISECONDS) }.getOrNull() }
            return OnlineSearchPage(list, list.size, n, false)
        } finally {
            pool.shutdownNow()
        }
    }

    private fun sodaSugTrackIds(keyword: String): List<String> = runCatching {
        val u = "$SODA_SUG?q=${enc(keyword)}&sug_scene=main&sug_search_id=${UUID.randomUUID()}"
        val j = JSONObject(Http.get(u, mapOf("User-Agent" to SODA_PC_UA, "Referer" to "https://www.qishui.com/"), timeoutMs = 6000).body)
        val arr = j.optJSONArray("sugs") ?: return@runCatching emptyList()
        val out = LinkedHashSet<String>()
        for (i in 0 until arr.length()) {
            val s = arr.optJSONObject(i) ?: continue
            if (s.optString("content_type") != "track") continue
            val id = s.optJSONObject("entity")?.optJSONObject("track")?.optString("id").orEmpty().trim()
            if (SODA_TRACK_ID.matches(id)) out.add(id)
        }
        out.toList()
    }.getOrDefault(emptyList())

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

    private fun sodaLyric(id: String): OnlineLyric = runCatching {
        val seo = sodaSeo(id)
        val raw = seo.optJSONObject("seo_track")?.optJSONObject("lyric")?.optString("content").orEmpty()
            .ifBlank { seo.optJSONObject("lyric")?.optString("content").orEmpty() }
        OnlineLyric(raw)
    }.getOrDefault(OnlineLyric())

    private fun sodaSearchPlaylists(keyword: String, page: Int, size: Int): OnlineSearchPage = runCatching {
        val u = "https://api.qishui.com/luna/search/playlist?device_platform=android&os=android&ssmix=a&aid=386088&app_name=luna&version_code=100198030&q=${enc(keyword)}&cursor=${(page - 1) * size}&count=$size"
        val j = JSONObject(Http.get(u, mapOf("User-Agent" to "com.luna.music/100198030 (Linux; U; Android 15)")).body)
        val arr = j.optJSONArray("playlist") ?: j.optJSONArray("data") ?: return@runCatching OnlineSearchPage()
        val list = (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.mapNotNull { it ->
            val id = it.optString("id").ifBlank { it.optString("playlist_id") }
            if (id.isBlank()) return@mapNotNull null
            OnlineCollection("soda", "playlist", id, it.optString("title", "未知歌单"), it.optString("cover"), "", it.optInt("count_tracks"))
        }
        OnlineSearchPage(collections = list, total = list.size, size = size)
    }.getOrDefault(OnlineSearchPage())

    private fun sodaPlaylistDetail(id: String): Pair<OnlineCollection, List<OnlineSong>> {
        val now = System.currentTimeMillis()
        val u = "https://api.qishui.com/luna/pc/playlist/detail?aid=386088&app_name=luna_pc&device_id=$now&iid=${now + 1}&version_name=3.3.0&playlist_id=$id&cursor=&count=100"
        val j = JSONObject(Http.get(u, mapOf("User-Agent" to "LunaPC/3.3.0(359450208)")).body)
        val data = j.optJSONObject("data") ?: throw IllegalStateException("汽水歌单不存在")
        val info = OnlineCollection("soda", "playlist", id, data.optString("title", "未知歌单"),
            data.optString("cover"), data.optJSONObject("owner")?.optString("name").orEmpty(), data.optInt("count_tracks"))
        val arr = data.optJSONArray("tracks") ?: return info to emptyList()
        val list = (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.mapNotNull { it ->
            val tid = it.optString("id").ifBlank { return@mapNotNull null }
            OnlineSong("soda", tid, it.optString("title", "未知歌曲"), it.optString("artist"), it.optString("album"),
                it.optLong("duration"), it.optString("cover"))
        }
        return info to list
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
