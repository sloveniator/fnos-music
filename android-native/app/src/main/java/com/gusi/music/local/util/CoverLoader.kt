package com.gusi.music.local.util

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.util.LruCache
import com.gusi.music.local.model.Track

/** 封面：本地音频取内嵌封面，在线/WebDAV 曲目取 pic 直链，失败回退字母占位图；LRU 缓存。 */
object CoverLoader {

    private val cache = LruCache<String, Bitmap>(48)

    fun load(context: Context, track: Track, size: Int = 160): Bitmap {
        val key = "${track.uri}|${track.pic}@$size"
        cache.get(key)?.let { return it }
        val remote = if (track.pic.startsWith("http://", true) || track.pic.startsWith("https://", true)) {
            readUrl(track.pic, size)
        } else null
        val bmp = remote
            ?: (if (track.isRemote) null else readEmbedded(context, track.uri))
            ?: placeholder(track.displayTitle, size)
        cache.put(key, bmp)
        return bmp
    }

    private fun readUrl(url: String, size: Int): Bitmap? = runCatching {
        val bytes = com.gusi.music.local.online.Http.client.newCall(
            okhttp3.Request.Builder().url(url).build()).execute().use { it.body?.bytes() } ?: return@runCatching null
        val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
        android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        val scale = maxOf(1, minOf(bounds.outWidth / size, bounds.outHeight / size))
        val opts = android.graphics.BitmapFactory.Options().apply { inSampleSize = scale }
        android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
    }.getOrNull()

    private fun readEmbedded(context: Context, uri: String): Bitmap? {
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(context, Uri.parse(uri))
            retriever.embeddedPicture?.let { bytes ->
                val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
                android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                val scale = maxOf(1, minOf(bounds.outWidth / 240, bounds.outHeight / 240))
                val opts = android.graphics.BitmapFactory.Options().apply { inSampleSize = scale }
                android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
            }
        } catch (_: Exception) {
            null
        } finally {
            runCatching { retriever.release() }
        }
    }

    private fun placeholder(title: String, size: Int): Bitmap {
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.shader = LinearGradient(0f, 0f, size.toFloat(), size.toFloat(), 0xFF4F8CFF.toInt(), 0xFF7C5CFF.toInt(), Shader.TileMode.CLAMP)
        canvas.drawRect(0f, 0f, size.toFloat(), size.toFloat(), paint)
        paint.shader = null
        paint.color = Color.WHITE
        paint.textSize = size * 0.46f
        paint.textAlign = Paint.Align.CENTER
        val ch = title.trim().take(1).ifEmpty { "♪" }
        val fm = paint.fontMetrics
        canvas.drawText(ch, size / 2f, size / 2f - (fm.ascent + fm.descent) / 2f, paint)
        return bmp
    }
}
