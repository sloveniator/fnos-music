package com.gusi.music.local.online

import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.Base64
import java.util.concurrent.TimeUnit

data class HttpResp(val status: Int, val headers: Map<String, String>, val body: String, val finalUrl: String = "") {
    val ok: Boolean get() = status in 200..299
    fun header(name: String): String =
        headers.entries.firstOrNull { it.key.equals(name, true) }?.value.orEmpty()
}

/** 统一网络层：在线音乐、第三方源脚本、WebDAV 与音频探活共用。 */
object Http {
    const val UA = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"

    private val cookieJar = object : CookieJar {
        private val store = HashMap<String, MutableList<Cookie>>()
        override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
            store[url.host] = cookies.toMutableList()
        }
        override fun loadForRequest(url: HttpUrl): List<Cookie> = store[url.host].orEmpty()
    }

    val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .cookieJar(cookieJar)
        .build()

    fun basicAuth(user: String, pass: String): String =
        "Basic " + Base64.getEncoder().encodeToString("$user:$pass".toByteArray(Charsets.UTF_8))

    fun request(
        url: String,
        method: String = "GET",
        headers: Map<String, String> = emptyMap(),
        body: String? = null,
        timeoutMs: Long = 15000,
        maxBodyBytes: Int = 0,
    ): HttpResp {
        val b = Request.Builder().url(url).header("User-Agent", UA)
        headers.forEach { (k, v) -> if (k.isNotBlank() && v.isNotBlank()) b.header(k, v) }
        val req = when (method.uppercase()) {
            "POST" -> b.post((body.orEmpty()).toRequestBody(bodyMediaType(headers, "application/json; charset=utf-8")))
            "HEAD" -> b.head()
            "PROPFIND" -> b.method("PROPFIND", body.orEmpty().toRequestBody(bodyMediaType(headers, "application/xml; charset=utf-8")))
            else -> b.get()
        }.build()
        val budget = timeoutMs.coerceIn(300, 60_000)
        // 连接超时同样受本次预算约束：死链 Host 不能先耗满默认 10s 连接时间再进入读超时
        client.newBuilder()
            .connectTimeout(budget.coerceAtMost(5000), TimeUnit.MILLISECONDS)
            .readTimeout(budget, TimeUnit.MILLISECONDS)
            .writeTimeout(budget, TimeUnit.MILLISECONDS)
            .build()
            .newCall(req).execute().use { r ->
                val h = HashMap<String, String>()
                r.headers.forEach { (k, v) -> h[k] = v }
                val text = runCatching {
                    val src = r.body?.byteStream() ?: return@runCatching ""
                    if (maxBodyBytes > 0) {
                        val buf = ByteArray(minOf(maxBodyBytes, 4096))
                        val out = ByteArrayOutputStreamLimited(maxBodyBytes)
                        while (out.size < maxBodyBytes) {
                            val read = src.read(buf)
                            if (read <= 0) break
                            out.write(buf, 0, minOf(read, maxBodyBytes - out.size))
                        }
                        out.toString()
                    } else {
                        src.readBytes().toString(Charsets.UTF_8)
                    }
                }.getOrDefault("")
                return HttpResp(r.code, h, text, r.request.url.toString())
            }
    }

    private class ByteArrayOutputStreamLimited(private val limit: Int) {
        private val buf = ByteArray(limit)
        var size: Int = 0
            private set
        fun write(bytes: ByteArray, off: Int, len: Int) {
            val n = minOf(len, limit - size)
            if (n <= 0) return
            System.arraycopy(bytes, off, buf, size, n)
            size += n
        }
        override fun toString(): String = String(buf, 0, size, Charsets.ISO_8859_1)
    }

    /** 请求体 mediaType 必须与调用方声明的 Content-Type 一致，否则 RequestBuilder 会以 body 类型覆盖表单头。 */
    internal fun bodyMediaType(headers: Map<String, String>, fallback: String): okhttp3.MediaType {
        val declared = headers.entries.firstOrNull { it.key.equals("Content-Type", true) }?.value
        return if (declared.isNullOrBlank()) fallback.toMediaType()
        else runCatching { declared.toMediaType() }.getOrDefault(fallback.toMediaType())
    }

    fun get(url: String, headers: Map<String, String> = emptyMap(), timeoutMs: Long = 15000): HttpResp =
        request(url, "GET", headers, timeoutMs = timeoutMs)

    fun post(url: String, json: String, headers: Map<String, String> = emptyMap(), timeoutMs: Long = 15000): HttpResp =
        request(url, "POST", headers, json, timeoutMs)

    fun getJson(url: String, headers: Map<String, String> = emptyMap()): JSONObject =
        JSONObject(get(url, headers).body)

    fun postJson(url: String, json: String, headers: Map<String, String> = emptyMap()): JSONObject =
        JSONObject(post(url, json, headers).body)

    private val AUDIO_EXT = Regex("\\.(?:mp3|m4a|aac|flac|wav|ogg|oga|opus|webm|mp4)$", RegexOption.IGNORE_CASE)
    private val GENERIC_BINARY = setOf("application/octet-stream", "binary/octet-stream")

    /** 纯逻辑：对齐网页端 probe.ts 的响应判定，必须 200/206 且有音频证据，拒绝 HTML/JSON 错误页。 */
    fun isPlayableAudio(
        status: Int,
        contentType: String,
        url: String,
        disposition: String = "",
        audioExt: String = "",
    ): Boolean {
        if (status != 200 && status != 206) return false
        val ct = contentType.lowercase().substringBefore(';').trim()
        if (ct.startsWith("audio/")) return true
        val name = runCatching {
            val enc = Regex("filename\\*\\s*=\\s*(?:UTF-8'')?([^;]+)", RegexOption.IGNORE_CASE).find(disposition)?.groupValues?.get(1)
            if (enc != null) java.net.URLDecoder.decode(enc.trim().trim('"'), "UTF-8")
            else Regex("filename\\s*=\\s*\"?([^\";]+)\"?", RegexOption.IGNORE_CASE).find(disposition)?.groupValues?.get(1)
                ?: java.net.URL(url).path
        }.getOrDefault(url)
        if (ct == "video/mp4" || ct == "application/mp4") {
            return audioExt.equals("m4a", true) || AUDIO_EXT.containsMatchIn(name)
        }
        if (ct.isEmpty() || ct in GENERIC_BINARY) return AUDIO_EXT.containsMatchIn(name)
        return false
    }

    /**
     * 音频直链探活：单次 GET Range 0-1023 只看响应头与 ≤1KB 数据，避免 HEAD+GET 双倍超时；
     * 冷 Host 直接短路，避免坏端点每首歌都占满超时预算。
     * 同时从 Range 响应头提取总字节数用于整曲/片段判定，避免试听片段被当作整曲缓存。
     */
    fun probeAudio(url: String, referer: String = "", timeoutMs: Long = OnlineResolvePolicy.PROBE_TIMEOUT_MS, audioExt: String = ""): Boolean =
        probeAudioDetail(url, referer, timeoutMs, audioExt).ok

    fun probeAudioDetail(
        url: String,
        referer: String = "",
        timeoutMs: Long = OnlineResolvePolicy.PROBE_TIMEOUT_MS,
        audioExt: String = "",
        expectedDurationMs: Long = 0L,
    ): AudioProbe {
        if (!url.startsWith("http://", true) && !url.startsWith("https://", true)) {
            return AudioProbe(false, null, AudioCompleteness.State.INCOMPLETE)
        }
        val hostKey = SourceHealth.hostKey(url)
        if (SourceHealth.endpoints.isCooling(hostKey)) {
            return AudioProbe(false, null, AudioCompleteness.State.INCOMPLETE)
        }
        val h = HashMap<String, String>()
        if (referer.isNotBlank()) h["Referer"] = referer
        h["Range"] = "bytes=0-1023"
        h["Accept"] = "*/*"
        val r = runCatching {
            request(url, "GET", h, timeoutMs = timeoutMs, maxBodyBytes = 1024)
        }.getOrNull()
        val ok = r != null && isPlayableAudio(r.status, r.header("Content-Type"), r.finalUrl.ifBlank { url }, r.header("Content-Disposition"), audioExt)
        if (!ok) {
            SourceHealth.endpoints.recordFailure(hostKey)
            return AudioProbe(false, null, AudioCompleteness.State.INCOMPLETE)
        }
        SourceHealth.endpoints.recordSuccess(hostKey)
        val total = AudioCompleteness.totalBytes(r!!.status, r.header("Content-Range"), r.header("Content-Length"))
        return AudioProbe(true, total, AudioCompleteness.state(total, expectedDurationMs))
    }
}

data class AudioProbe(
    val ok: Boolean,
    val totalBytes: Long?,
    val state: AudioCompleteness.State,
)

/** 纯逻辑：用 Range 探活响应头中的总字节数与曲目标注时长判定直链是否为试听/截断片段。 */
object AudioCompleteness {

    enum class State { COMPLETE, UNKNOWN, INCOMPLETE }

    /** 保守音乐码率下界 48kbps = 6000 B/s；整曲在该码率下至少占用 expectedBytes 字节。 */
    const val MIN_BYTES_PER_SEC = 6000L
    /** ID3 标签与容器头容差，避免短曲被边界误判。 */
    const val TOLERANCE_BYTES = 4096L

    /** 206 必须读 Content-Range 的 `/total`（Content-Length 只是本段长度）；200 才能读 Content-Length。 */
    fun totalBytes(status: Int, contentRange: String, contentLength: String): Long? = when (status) {
        206 -> contentRange.substringAfterLast('/').trim().toLongOrNull()?.takeIf { it > 0 }
        200 -> contentLength.trim().toLongOrNull()?.takeIf { it > 0 }
        else -> null
    }

    fun state(totalBytes: Long?, expectedDurationMs: Long): State {
        if (totalBytes == null || expectedDurationMs <= 0) return State.UNKNOWN
        val minBytes = expectedDurationMs / 1000L * MIN_BYTES_PER_SEC + TOLERANCE_BYTES
        return if (totalBytes >= minBytes) State.COMPLETE else State.INCOMPLETE
    }

    /** 候选优选：完整 > 长度未知 > 片段；同档按总字节降序，片段兜底取最长者。 */
    fun <T> pickBest(candidates: List<T>, totalBytesOf: (T) -> Long?, stateOf: (T) -> State): T? =
        candidates.maxWithOrNull(
            compareBy<T> { stateOf(it).rank }.thenBy { totalBytesOf(it) ?: 0L }
        )

    private val State.rank: Int
        get() = when (this) {
            State.COMPLETE -> 2
            State.UNKNOWN -> 1
            State.INCOMPLETE -> 0
        }
}
