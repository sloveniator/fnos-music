package com.gusi.music.local.webdav

import com.gusi.music.local.db.Database
import com.gusi.music.local.model.Track
import com.gusi.music.local.online.Http
import com.gusi.music.local.online.OnlineRepository
import org.json.JSONArray
import org.w3c.dom.Element
import java.net.URLDecoder
import java.net.URLEncoder
import javax.xml.parsers.DocumentBuilderFactory

/**
 * WebDAV 远程文件夹刮削、索引与读取：
 *   PROPFIND Depth:1 逐级列目录 → 索引入库 → 音频条目以 Basic 鉴权 GET/Range 直接交给 MediaPlayer 播放。
 * 与「本地文件夹检索」并列，远程文件不复制到本机。
 */
object WebDavClient {

    private val AUDIO_EXT = setOf("mp3", "flac", "m4a", "wav", "ogg", "opus", "aac", "ape", "wma", "aiff", "alac", "mp4")

    data class Entry(
        val path: String,
        val name: String,
        val isDir: Boolean,
        val sizeBytes: Long = 0,
        val modified: Long = 0,
    )

    const val PROPFIND_BODY = "<?xml version=\"1.0\" encoding=\"utf-8\"?>" +
        "<D:propfind xmlns:D=\"DAV:\"><D:prop>" +
        "<D:resourcetype/><D:getcontentlength/><D:getlastmodified/><D:displayname/>" +
        "</D:prop></D:propfind>"

    fun isAudio(name: String): Boolean = name.substringAfterLast('.', "").lowercase() in AUDIO_EXT
    fun isLrc(name: String): Boolean = name.endsWith(".lrc", true)

    fun urlOf(base: String, path: String): String {
        val root = base.trim().trimEnd('/')
        if (path.isBlank() || path == "/") return "$root/"
        return root + "/" + path.trim('/').split('/').joinToString("/") {
            URLEncoder.encode(it, "UTF-8").replace("+", "%20")
        }
    }

    fun authHeaders(account: Database.WebDavAccount): Map<String, String> =
        if (account.username.isBlank()) emptyMap()
        else mapOf("Authorization" to Http.basicAuth(account.username, account.password))

    fun authHeadersJson(account: Database.WebDavAccount): String =
        OnlineRepository.headersJson(authHeaders(account))

    /** 纯逻辑：把 WebDAV MULTISTATUS XML 解析成条目列表；href 做 URL 解码并归并到账号根路径。 */
    fun parseMultistatus(xml: String, basePath: String = ""): List<Entry> {
        val doc = DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }
            .newDocumentBuilder().parse(xml.byteInputStream(Charsets.UTF_8))
        // WebDAV MULTISTATUS 通常带 DAV: 命名空间（D:response 或默认 xmlns="DAV:"），
        // 必须按命名空间感知匹配 localName，否则 getElementsByTagName("response") 恒为空。
        val responses = doc.getElementsByTagNameNS("*", "response")
        val out = ArrayList<Entry>()
        val root = basePath.trim('/')
        for (i in 0 until responses.length) {
            val node = responses.item(i) as? Element ?: continue
            val href = childText(node, "href") ?: continue
            val decoded = runCatching { URLDecoder.decode(href.substringBefore('?'), "UTF-8") }.getOrDefault(href)
            var path = decoded.trim('/')
            if (path.equals(root, true)) continue
            if (root.isNotBlank() && path.startsWith(root + "/", true)) path = path.substring(root.length + 1)
            val name = childText(node, "displayname")?.takeIf { it.isNotBlank() } ?: path.substringAfterLast('/')
            val isDir = hasChild(node, "collection")
            val size = childText(node, "getcontentlength")?.toLongOrNull() ?: 0L
            val modified = childText(node, "getlastmodified")?.let { parseHttpDate(it) } ?: 0L
            if (path.isNotBlank()) out.add(Entry(path, name, isDir, size, modified))
        }
        return out
    }

    fun list(account: Database.WebDavAccount, path: String = ""): List<Entry> {
        val resp = Http.request(urlOf(account.url, path), "PROPFIND",
            authHeaders(account) + mapOf("Depth" to "1", "Accept" to "application/xml, text/xml"),
            PROPFIND_BODY, timeoutMs = 15000)
        if (resp.status !in 200..299) throw IllegalStateException("WebDAV 列目录失败（HTTP ${resp.status}）")
        return parseMultistatus(resp.body)
    }

    /** 递归刮削所选 WebDAV 根目录下的全部子目录，结果写入 webdav_index。 */
    fun scrape(account: Database.WebDavAccount, startPath: String = "", maxEntries: Int = 3000): Pair<Int, Int> {
        val all = ArrayList<Database.WebDavEntry>()
        val queue = ArrayDeque<String>()
        queue.add(startPath)
        val visited = HashSet<String>()
        var dirs = 0
        while (queue.isNotEmpty() && all.size < maxEntries) {
            val dir = queue.removeFirst()
            val norm = dir.trim('/')
            if (!visited.add(norm)) continue
            val entries = runCatching { list(account, norm) }.getOrDefault(emptyList())
            for (e in entries) {
                val full = if (norm.isBlank()) e.path else "$norm/${e.path.trim('/')}"
                all.add(Database.WebDavEntry(account.id, full, e.name, e.isDir, e.sizeBytes, e.modified))
                if (e.isDir && visited.size < 64) queue.add(full)
                if (all.size >= maxEntries) break
            }
            dirs++
        }
        db()?.replaceWebDavIndex(account.id, all)
        return dirs to all.size
    }

    /** 从索引生成可播放曲目：音频条目 + 同目录同名 .lrc 关联。 */
    fun indexedTracks(account: Database.WebDavAccount, entries: List<Database.WebDavEntry>): List<Track> {
        val lrcByBase = HashMap<String, String>()
        entries.filter { !it.isDir && isLrc(it.name) }.forEach { e ->
            val base = e.path.substringBeforeLast('.').lowercase()
            lrcByBase[base] = urlOf(account.url, e.path)
        }
        val auth = authHeadersJson(account)
        return entries.filter { !it.isDir && isAudio(it.name) }.map { e ->
            val name = e.name.substringBeforeLast('.')
            Track(
                uri = urlOf(account.url, e.path),
                title = name,
                artist = e.path.trim('/').substringBeforeLast('/').ifBlank { "WebDAV" }.substringAfterLast('/'),
                album = account.name,
                sizeBytes = e.sizeBytes,
                folder = e.path.substringBeforeLast('/'),
                lyricsPath = lrcByBase[name.lowercase()],
                source = Track.SOURCE_WEBDAV,
                sourceKey = "webdav:${account.id}:${e.path}",
                headers = auth,
            )
        }
    }

    private fun db(): Database? = runCatching { com.gusi.music.local.App.db }.getOrNull()

    private fun childText(node: Element, tag: String): String? {
        val list = node.getElementsByTagNameNS("*", tag)
        for (i in 0 until list.length) {
            (list.item(i) as? Element)?.textContent?.let { return it.trim() }
        }
        return null
    }

    private fun hasChild(node: Element, tag: String): Boolean =
        node.getElementsByTagNameNS("*", tag).length > 0

    /** RFC 1123 / ISO-8601 时间转毫秒，失败回 0。 */
    fun parseHttpDate(s: String): Long {
        val iso = runCatching { java.time.Instant.parse(s).toEpochMilli() }.getOrDefault(0L)
        if (iso > 0) return iso
        val fmt = java.text.SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss 'GMT'", java.util.Locale.ENGLISH).apply {
            timeZone = java.util.TimeZone.getTimeZone("GMT")
        }
        return runCatching { fmt.parse(s)?.time ?: 0L }.getOrDefault(0L)
    }
}
