package com.gusi.music.local.online

import com.gusi.music.local.model.Track
import org.json.JSONArray
import org.json.JSONObject

/** 在线曲目：与网页端 /web/api/online/search 返回的字段语义对齐。 */
data class OnlineSong(
    val source: String,
    val id: String,
    val name: String,
    val singer: String,
    val album: String = "",
    val durationMs: Long = 0,
    val pic: String = "",
    val rate: Float = 1f,
    val raw: JSONObject = JSONObject(),
) {
    val key: String get() = "$source:$id"
    val mergeKey: String get() = normalize(name) + "|" + normalize(singer, true)

    fun toTrack(playUrl: String, lyricText: String = "", headers: String = ""): Track = Track(
        uri = playUrl,
        title = name,
        artist = singer,
        album = album,
        durationMs = durationMs,
        pic = pic,
        source = Track.SOURCE_ONLINE,
        sourceKey = key,
        rate = rate,
        lyricText = lyricText,
        headers = headers,
    )

    companion object {
        fun normalize(s: String, stripBracket: Boolean = false): String {
            var t = s.lowercase().replace(Regex("[\\s\\u3000]+"), "")
            if (stripBracket) t = t.replace(Regex("[（(【\\[][^）)】\\]]*[）)】\\]]"), "")
            return t.replace(Regex("[·・.,，、;；:：!！?？'\"’‘“”`~^&+*#@$%|/\\\\\\-–—_]"), "")
        }
    }
}

data class OnlineCollection(
    val source: String,
    val type: String,   // album | playlist | artist
    val id: String,
    val name: String,
    val pic: String = "",
    val desc: String = "",
    val songCount: Int = 0,
) {
    val favoriteKey: String get() = "$source:$type:$id"
}

data class OnlineSearchPage(
    val songs: List<OnlineSong> = emptyList(),
    val total: Int = 0,
    val size: Int = 0,
    val hasMore: Boolean = false,
    val collections: List<OnlineCollection> = emptyList(),
)

data class OnlineLyric(val lrc: String = "", val tlyric: String = "") {
    /** 把原词与翻译行按时间轴合并成播放页可直接用的 LRC 文本。 */
    fun merged(): String {
        if (tlyric.isBlank()) return lrc
        val lines = lrc.lines().toMutableList()
        val tl = LyricHelper.parse(tlyric)
        val idx = HashMap<Long, String>()
        tl.forEach { (t, text) -> idx[t] = text }
        val out = ArrayList<String>()
        for (line in lines) {
            out.add(line)
            val t = LyricHelper.timeOf(line)
            if (t != null && idx.containsKey(t) && idx[t]!!.isNotBlank()) {
                out.add("[${LyricHelper.fmt(t)}]${idx[t]}")
            }
        }
        return out.joinToString("\n")
    }
}

object LyricHelper {
    private val TAG = Regex("\\[(\\d{1,3}):(\\d{2})(?:[.:](\\d{1,3}))?\\]")

    fun timeOf(line: String): Long? {
        val m = TAG.find(line) ?: return null
        val min = m.groupValues[1].toLongOrNull() ?: return null
        val sec = m.groupValues[2].toLongOrNull() ?: return null
        val frac = (m.groupValues[3].ifBlank { "0" }).padEnd(3, '0').take(3).toLongOrNull() ?: 0
        return min * 60000 + sec * 1000 + frac
    }

    fun fmt(ms: Long): String = "%02d:%02d.%03d".format(ms / 60000, (ms / 1000) % 60, ms % 1000)

    fun parse(text: String): List<Pair<Long, String>> {
        val out = ArrayList<Pair<Long, String>>()
        text.lines().forEach { line ->
            val t = timeOf(line) ?: return@forEach
            val body = TAG.replace(line, "").trim()
            if (body.isNotBlank()) out.add(t to body)
        }
        return out.sortedBy { it.first }
    }
}

/** 纯逻辑：跨源单曲按「歌名|歌手」去重，集合类型不去重。 */
object OnlineMerge {
    fun dedupeSongs(inputs: List<OnlineSong>): List<OnlineSong> {
        val seen = HashSet<String>()
        return inputs.filter { s ->
            if (s.mergeKey.replace("|", "").isEmpty()) true else seen.add(s.mergeKey)
        }
    }

    fun compareVersion(a: String, b: String): Int {
        val pa = a.trim().trimStart('v', 'V').split(Regex("[.\\-_]")).map { it.toIntOrNull() ?: 0 }
        val pb = b.trim().trimStart('v', 'V').split(Regex("[.\\-_]")).map { it.toIntOrNull() ?: 0 }
        for (i in 0 until maxOf(pa.size, pb.size)) {
            val x = pa.getOrElse(i) { 0 }
            val y = pb.getOrElse(i) { 0 }
            if (x != y) return x.compareTo(y)
        }
        return 0
    }

    fun parseScriptMeta(script: String): Map<String, String> {
        val out = HashMap<String, String>()
        for (key in listOf("name", "description", "version", "author", "homepage")) {
            val m = Regex("@$key[ \\t]+([^\\r\\n]+)").find(script)
            if (m != null) out[key] = m.groupValues[1].replace(Regex("[*\\s]+\$"), "").trim()
        }
        return out
    }
}

fun JSONArray.strings(): List<String> = (0 until length()).map { optString(it) }
