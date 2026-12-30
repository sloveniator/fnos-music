package com.gusi.music.local.library

import android.content.Context
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Handler
import android.os.Looper
import com.gusi.music.local.App
import com.gusi.music.local.db.Database
import com.gusi.music.local.model.Track
import com.gusi.music.local.online.Http
import com.gusi.music.local.online.OnlineRepository
import com.gusi.music.local.playback.PlaybackService
import okhttp3.Request
import java.io.File
import java.util.Locale
import kotlin.concurrent.thread

/**
 * 在线曲目下载到本地文件夹：
 * 复用在线直链解析（pending:// 惰性解析 + 缓存），带原请求头流式落盘，
 * 写入同名 .lrc 旁挂歌词，并登记为 SOURCE_IMPORTED 本地曲目，离线可播、纳入本地曲库。
 */
object Downloader {

    const val DOWNLOAD_FOLDER = "古四音乐下载"

    data class Result(val file: File, val trackId: Long, val bytes: Long, val alreadyExists: Boolean = false)

    /** 纯逻辑：清洗文件名，避免路径分隔符、控制字符和过长文件名导致落盘失败。 */
    fun safeFileName(title: String, artist: String, id: Long): String {
        val clean = { s: String ->
            s.replace(Regex("[\\\\/:*?\"<>|\\x00-\\x1f]"), "_")
                .trim()
                .replace(Regex("\\s+"), " ")
                .take(60)
        }
        val t = clean(title).ifBlank { "track_$id" }
        val a = clean(artist)
        val base = if (a.isBlank() || a == "未知歌手") t else "$t - $a"
        return "$base ($id)".take(120)
    }

    /** 纯逻辑：按响应 Content-Type 与最终 URL 推断音频扩展名，拒绝非音频响应。 */
    fun extension(contentType: String, url: String, disposition: String = ""): String? {
        val ct = contentType.lowercase(Locale.ROOT).substringBefore(';').trim()
        val byType = when {
            ct == "audio/mpeg" || ct == "audio/mp3" -> "mp3"
            ct == "audio/mp4" || ct == "audio/x-m4a" || ct == "audio/aac" -> "m4a"
            ct == "audio/flac" || ct == "audio/x-flac" -> "flac"
            ct == "audio/ogg" || ct == "audio/opus" -> "ogg"
            ct == "audio/wav" || ct == "audio/x-wav" -> "wav"
            ct.startsWith("audio/") -> ct.substringAfter("audio/").ifBlank { "mp3" }
            else -> null
        }
        if (byType != null) return byType
        val name = Regex("filename\\*\\s*=\\s*(?:UTF-8'')?([^;]+)", RegexOption.IGNORE_CASE)
            .find(disposition)?.groupValues?.get(1)
            ?: Regex("filename\\s*=\\s*\"?([^\";]+)\"?", RegexOption.IGNORE_CASE)
                .find(disposition)?.groupValues?.get(1)
            ?: url.substringBefore('?').substringAfterLast('/')
        val ext = name.substringAfterLast('.').lowercase(Locale.ROOT)
        return if (ext in Scanner.AUDIO_EXT) ext else null
    }

    fun downloadDir(context: Context): File =
        File(Scanner.usableExternalDir(context), DOWNLOAD_FOLDER).apply { mkdirs() }

    /** 后台下载并在主线程回调；onProgress 为 0..100。 */
    fun downloadAsync(
        context: Context,
        trackId: Long,
        onProgress: (Int) -> Unit = {},
        onResult: (Result?) -> Unit,
    ) {
        val appCtx = context.applicationContext
        val main = Handler(Looper.getMainLooper())
        thread(name = "online-download") {
            val r = runCatching { download(appCtx, App.db, trackId, onProgress) }.getOrNull()
            main.post { onResult(r) }
        }
    }

    /** 阻塞下载：必须在后台线程调用。 */
    fun download(
        context: Context,
        db: Database,
        trackId: Long,
        onProgress: (Int) -> Unit = {},
    ): Result? {
        val track = db.getTrack(trackId) ?: return null
        DownloadTasks.start(track.id, track.displayTitle)
        var succeeded = false
        val reportProgress: (Int) -> Unit = { pct ->
            DownloadTasks.progress(track.id, pct)
            onProgress(pct)
        }
        var url = track.playUrl
        var headers = track.headers
        var lyricText = track.lyricText

        if (url.isBlank() && track.uri.startsWith(PlaybackService.PENDING_SCHEME, true)) {
            val song = OnlineRepository.songFromTrack(track) ?: return null
            val resolved = runCatching { OnlineRepository.resolve(db, song) }.getOrNull() ?: return null
            url = resolved.url
            headers = resolved.headers
            val lyric = OnlineRepository.lyric(db, song, resolved.via)
            lyricText = lyric.merged()
            if (track.playUrl.isBlank()) db.updateOnlinePlayUrl(track.id, url, headers, lyricText)
        }
        if (!url.startsWith("http://", true) && !url.startsWith("https://", true)) {
            invalidateFailedUrl(track, url, db)
            return null
        }

        val dir = downloadDir(context)
        val base = safeFileName(track.displayTitle, track.displayArtist, track.id)
        val req = Request.Builder()
            .url(url)
            .header("User-Agent", Http.UA)
            .apply { parseHeaders(headers).forEach { (k, v) -> if (k.isNotBlank() && v.isNotBlank()) header(k, v) } }
            .get()
            .build()
        val client = Http.client.newBuilder()
            .connectTimeout(10, java.util.concurrent.TimeUnit.SECONDS)
            .readTimeout(90, java.util.concurrent.TimeUnit.SECONDS)
            .build()
        val tmp = File(dir, "$base.part")
        var failed = false
        try {
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) { failed = true; return null }
                val ct = resp.header("Content-Type").orEmpty()
                val finalUrl = resp.request.url.toString()
                val disposition = resp.header("Content-Disposition").orEmpty()
                val ext = extension(ct, finalUrl, disposition)
                    ?: if (Http.isPlayableAudio(resp.code, ct, finalUrl, disposition, "")) "mp3"
                    else { failed = true; return null }
                val existing = File(dir, "$base.$ext")
                if (existing.isFile && existing.length() > 0) {
                    ensureSidecar(existing, lyricText)
                    succeeded = true
                    return Result(existing, registerLocal(track, existing, lyricText, db), existing.length(), true)
                }
                val body = resp.body ?: run { failed = true; return null }
                val total = body.contentLength()
                var written = 0L
                body.byteStream().use { input ->
                    tmp.outputStream().use { out ->
                        val buf = ByteArray(8192)
                        while (true) {
                            val n = input.read(buf)
                            if (n <= 0) break
                            out.write(buf, 0, n)
                            written += n
                            if (total > 0) reportProgress((written * 100 / total).toInt().coerceIn(0, 99))
                        }
                        out.flush()
                    }
                }
                if (written < 256L) { failed = true; return null }
                if (!tmp.renameTo(existing)) {
                    if (!existing.delete() || !tmp.renameTo(existing)) { failed = true; return null }
                }
                ensureSidecar(existing, lyricText)
                MediaScannerConnection.scanFile(context, arrayOf(existing.absolutePath), arrayOf("audio/*"), null)
                succeeded = true
                return Result(existing, registerLocal(track, existing, lyricText, db), written, false)
            }
        } catch (_: Exception) {
            failed = true
            return null
        } finally {
            if (tmp.exists()) runCatching { tmp.delete() }
            // 坏直链必须失效并清缓存，否则「重试失败项 / 再次下载」会重复命中同一死链
            if (failed) invalidateFailedUrl(track, url, db)
            DownloadTasks.finish(track.id, succeeded && !failed, if (succeeded && !failed) "" else "下载失败，可重试")
        }
    }

    /** 与播放失败处理对齐：使内存直链缓存与 DB 回填同时失效，保留 pending:// 稳定身份供重新解析。 */
    private fun invalidateFailedUrl(track: Track, url: String, db: Database) {
        val song = OnlineRepository.songFromTrack(track)
        OnlineRepository.invalidatePlayUrl(song?.source.orEmpty(), song?.id.orEmpty(), url)
        if (track.playUrl.isNotBlank()) db.clearOnlinePlayUrl(track.id)
    }

    private fun parseHeaders(raw: String): Map<String, String> {
        val out = HashMap<String, String>()
        runCatching {
            val arr = org.json.JSONArray(raw)
            for (i in 0 until arr.length()) {
                val pair = arr.optJSONArray(i) ?: continue
                if (pair.length() >= 2) out[pair.optString(0)] = pair.optString(1)
            }
        }
        return out
    }

    private fun ensureSidecar(file: File, lyricText: String) {
        if (lyricText.isBlank()) return
        runCatching {
            File(file.parentFile, file.nameWithoutExtension + ".lrc")
                .writeText(lyricText, Charsets.UTF_8)
        }
    }

    private fun registerLocal(track: Track, file: File, lyricText: String, db: Database): Long {
        val lrc = File(file.parentFile, file.nameWithoutExtension + ".lrc")
        val local = Track(
            uri = Uri.fromFile(file).toString(),
            title = track.displayTitle,
            artist = track.displayArtist,
            album = track.displayAlbum,
            durationMs = track.durationMs,
            sizeBytes = file.length(),
            folder = DOWNLOAD_FOLDER,
            lyricsPath = if (lrc.isFile) lrc.absolutePath else null,
            source = Track.SOURCE_IMPORTED,
            pic = track.pic,
            lyricText = lyricText,
            sourceKey = "download:${track.sourceKey.ifBlank { track.id.toString() }}",
        )
        db.upsertTracks(listOf(local))
        return db.findByUri(local.uri)?.id ?: -1L
    }
}
