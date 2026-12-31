package com.gusi.music.local.cloud

import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets

/**
 * 古四音乐云端统一入口。
 * 域名 https://music.slceleto.eu.org 反代群晖 Docker 43000；
 * 后续账号登录、云端记录备份与云端设置均复用 BASE_URL，避免在业务页面散落硬编码地址。
 */
object CloudApi {
    const val BASE_URL = "https://music.slceleto.eu.org"
    private const val DEFAULT_TIMEOUT_MS = 6000

    data class DailyQuote(
        val id: String,
        val text: String,
        val author: String,
        val source: String,
        val school: String,
        val date: String,
    )

    /** 把相对路径解析到统一云端域名；只接受同源绝对 URL，避免下载被导向外部主机。 */
    fun resolveUrl(path: String): String? {
        val spec = if (path.startsWith("/")) BASE_URL + path else if (path.startsWith(BASE_URL)) path else return null
        return if (spec.startsWith("https://")) spec else null
    }

    fun get(path: String, timeoutMs: Int = DEFAULT_TIMEOUT_MS): String? {
        val spec = resolveUrl(path) ?: return null
        var conn: HttpURLConnection? = null
        return try {
            conn = URL(spec).openConnection() as HttpURLConnection
            conn.requestMethod = "GET"
            conn.connectTimeout = timeoutMs
            conn.readTimeout = timeoutMs
            conn.setRequestProperty("Accept", "application/json")
            conn.setRequestProperty("Cache-Control", "no-cache")
            if (conn.responseCode != HttpURLConnection.HTTP_OK) return null
            conn.inputStream.use { stream ->
                BufferedReader(InputStreamReader(stream, StandardCharsets.UTF_8)).use { br ->
                    val sb = StringBuilder()
                    var line: String?
                    while (br.readLine().also { line = it } != null) sb.append(line)
                    sb.toString()
                }
            }
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    fun getJson(path: String, timeoutMs: Int = DEFAULT_TIMEOUT_MS): JSONObject? {
        val body = get(path, timeoutMs) ?: return null
        return runCatching { JSONObject(body) }.getOrNull()
    }

    fun dailyQuote(): DailyQuote? {
        val obj = getJson("/api/quotes/daily") ?: return null
        val text = obj.optString("text")
        if (text.isBlank()) return null
        return DailyQuote(
            id = obj.optString("id"),
            text = text,
            author = obj.optString("author").ifBlank { "佚名" },
            source = obj.optString("source"),
            school = obj.optString("school"),
            date = obj.optString("date"),
        )
    }

    fun randomQuote(): DailyQuote? {
        val obj = getJson("/api/quotes/random") ?: return null
        val text = obj.optString("text")
        if (text.isBlank()) return null
        return DailyQuote(
            id = obj.optString("id"),
            text = text,
            author = obj.optString("author").ifBlank { "佚名" },
            source = obj.optString("source"),
            school = obj.optString("school"),
            date = obj.optString("date"),
        )
    }
}
