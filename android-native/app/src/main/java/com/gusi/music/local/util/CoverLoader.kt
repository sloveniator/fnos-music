package com.gusi.music.local.util

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Shader
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.util.LruCache
import android.widget.ImageView
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.model.Track
import com.gusi.music.local.online.Http
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * 封面：本地音频取内嵌封面，在线曲目取 pic 直链，失败回退字母占位图。
 * 形状通过离线抗锯齿 alpha 掩膜 PNG + DST_IN 混合生成，规避部分 Android 渲染后端
 * 将椭圆/圆角路径近似成八边形的问题；圆形与圆角方形均在位图层一次性完成。
 * 所有 UI 绑定走 bind() 在后台线程拉取（短超时 + 复用令牌），避免主线程网络 I/O 卡住列表与播放。
 */
object CoverLoader {

    /** 按字节预算缓存：全屏大图与列表小图共存时不会因 96 个条目上限被提前淘汰。 */
    private val cache = object : LruCache<String, Bitmap>(8 * 1024 * 1024) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
    }
    /** 远端封面原始字节缓存：同一 URL 在不同尺寸（缩略图 / 全屏 / 广场卡片）间只下载一次。 */
    private val rawUrlBytes = object : LruCache<String, ByteArray>(6 * 1024 * 1024) {
        override fun sizeOf(key: String, value: ByteArray): Int = value.size
    }
    private val executor = Executors.newFixedThreadPool(3) { r ->
        Thread(r, "cover-loader").apply { isDaemon = true }
    }
    private var circleMask: Bitmap? = null
    private var roundedMask: Bitmap? = null

    /** 供后台线程直接取圆形封面 bitmap；UI 线程禁止调用，请使用 bind()。 */
    fun load(context: Context, track: Track, size: Int = 160): Bitmap =
        loadShaped(context, track, size, rounded = false)

    /** v1.0.48 全屏方形封套：圆角方形封面 bitmap（与圆形中心标同图不同形）。 */
    fun loadSquare(context: Context, track: Track, size: Int = 160): Bitmap =
        loadShaped(context, track, size, rounded = true)

    private fun loadShaped(context: Context, track: Track, size: Int, rounded: Boolean): Bitmap {
        val key = (if (rounded) "sq:" else "") + cacheKey(track, size)
        cache.get(key)?.let { return it }
        val remote = if (track.pic.startsWith("http://", true) || track.pic.startsWith("https://", true)) {
            readUrl(track.pic, size)
        } else null
        val local = if (track.uri.startsWith("pending://", true)) null else readEmbedded(context, track.effectiveUri, size)
        val bmp = applyShape(context, remote ?: local ?: placeholder(track.displayTitle, size), rounded = rounded)
        putCached(key, bmp)
        return bmp
    }

    /** 供后台线程取圆形在线封面 bitmap。 */
    fun loadUrl(url: String, title: String, size: Int = 160): Bitmap {
        if (url.isBlank()) return applyShape(App.context, placeholder(title, size), rounded = false)
        val key = urlCacheKey(url, size)
        cache.get(key)?.let { return it }
        val bmp = applyShape(App.context, readUrl(url, size) ?: placeholder(title, size), rounded = false)
        putCached(key, bmp)
        return bmp
    }

    /** 供后台线程取圆角方形在线封面 bitmap（歌单广场正方形卡片）。 */
    fun loadSquareUrl(url: String, title: String, size: Int = 160, radiusPx: Float): Bitmap {
        val key = squareUrlCacheKey(url, size, radiusPx)
        cache.get(key)?.let { return it }
        val raw = if (url.isBlank()) placeholder(title, size)
        else readUrl(url, size) ?: placeholder(title, size)
        val bmp = applyShape(App.context, raw, rounded = true)
        putCached(key, bmp)
        return bmp
    }

    private class BindState(val key: String)

    /** 纯逻辑：封面身份键，用于判断重复绑定是否可跳过，避免每次状态快照重置占位图。 */
    internal fun cacheKey(track: Track, size: Int): String = "${track.effectiveUri}|${track.pic}@$size"

    internal fun urlCacheKey(url: String, size: Int): String = "url:$url@$size"

    internal fun squareUrlCacheKey(url: String, size: Int, radiusPx: Float): String =
        "square:$url@$size@${radiusPx.toInt()}"

    /** 仅当 View 尚未绑定该封面或封面身份变化时才需要重新绑定。 */
    internal fun shouldRebind(view: ImageView, key: String): Boolean {
        val state = view.tag as? BindState ?: return true
        return state.key != key
    }

    internal fun boundKey(view: ImageView): String? = (view.tag as? BindState)?.key

    /** 命中缓存时同步返回 bitmap，避免异步绑定过程中的占位图闪回。 */
    internal fun cached(track: Track, size: Int): Bitmap? = cache.get(cacheKey(track, size))

    /** 同曲任意已缓存尺寸的低清预览：全屏打开瞬间先显示可辨识封面，随后替换为高清大图。 */
    internal fun preview(track: Track, size: Int): Bitmap? {
        val prefix = "${track.effectiveUri}|${track.pic}@"
        var bestSize = 0
        var bestBmp: Bitmap? = null
        for ((key, bmp) in cache.snapshot()) {
            if (!key.startsWith(prefix)) continue
            val cachedSize = key.substringAfter(prefix).toIntOrNull() ?: continue
            if (cachedSize in (bestSize + 1)..size) {
                bestSize = cachedSize
                bestBmp = bmp
            }
        }
        return bestBmp
    }

    private fun putCached(key: String, bmp: Bitmap) {
        if (bmp.byteCount <= cache.maxSize() / 4) cache.put(key, bmp)
    }

    internal fun cachedUrl(url: String, size: Int): Bitmap? = cache.get(urlCacheKey(url, size))

    private fun cachedSquareUrl(url: String, size: Int, radiusPx: Float): Bitmap? =
        cache.get(squareUrlCacheKey(url, size, radiusPx))

    /** UI 列表/详情异步绑定圆形封面：同一封面不重置；缓存命中直接显示。 */
    fun bind(view: ImageView, track: Track, size: Int = 160) {
        val key = cacheKey(track, size)
        if (!shouldRebind(view, key)) return
        cached(track, size)?.let { bmp ->
            view.tag = BindState(key)
            view.setImageBitmap(bmp)
            return
        }
        val ctx = view.context
        val state = BindState(key)
        view.tag = state
        view.setImageBitmap(preview(track, size) ?: applyShape(ctx, placeholder(track.displayTitle, size), rounded = false))
        executor.execute {
            val bmp = runCatching { load(ctx, track, size) }
                .getOrDefault(applyShape(ctx, placeholder(track.displayTitle, size), rounded = false))
            view.post {
                if (view.tag === state) view.setImageBitmap(bmp)
            }
        }
    }

    /** v1.0.48 全屏方形封套绑定：圆角方形掩膜，缓存键与圆形分离避免串图。 */
    fun bindSquare(view: ImageView, track: Track, size: Int = 160) {
        val key = "sq:" + cacheKey(track, size)
        if (!shouldRebind(view, key)) return
        cachedSquareTrack(track, size)?.let { bmp ->
            view.tag = BindState(key)
            view.setImageBitmap(bmp)
            return
        }
        val ctx = view.context
        val state = BindState(key)
        view.tag = state
        view.setImageBitmap(applyShape(ctx, placeholder(track.displayTitle, size), rounded = true))
        executor.execute {
            val bmp = runCatching { loadSquare(ctx, track, size) }
                .getOrDefault(applyShape(ctx, placeholder(track.displayTitle, size), rounded = true))
            view.post {
                if (view.tag === state) view.setImageBitmap(bmp)
            }
        }
    }

    private fun cachedSquareTrack(track: Track, size: Int): Bitmap? =
        cache.get("sq:" + cacheKey(track, size))

    fun bindUrl(view: ImageView, url: String, title: String, size: Int = 160) {
        val key = urlCacheKey(url, size)
        if (!shouldRebind(view, key)) return
        cachedUrl(url, size)?.let { bmp ->
            view.tag = BindState(key)
            view.setImageBitmap(bmp)
            return
        }
        val state = BindState(key)
        view.tag = state
        view.setImageBitmap(applyShape(view.context, placeholder(title, size), rounded = false))
        if (url.isBlank()) return
        executor.execute {
            val bmp = runCatching { loadUrl(url, title, size) }
                .getOrDefault(applyShape(view.context, placeholder(title, size), rounded = false))
            view.post {
                if (view.tag === state) view.setImageBitmap(bmp)
            }
        }
    }

    /** 歌单广场圆角方形封面绑定。 */
    fun bindSquareUrl(view: ImageView, url: String, title: String, size: Int = 160, radiusDp: Float = 10f) {
        val radiusPx = radiusDp * view.context.resources.displayMetrics.density
        val key = squareUrlCacheKey(url, size, radiusPx)
        if (!shouldRebind(view, key)) return
        cachedSquareUrl(url, size, radiusPx)?.let { bmp ->
            view.tag = BindState(key)
            view.setImageBitmap(bmp)
            return
        }
        val state = BindState(key)
        view.tag = state
        view.setImageBitmap(applyShape(view.context, placeholder(title, size), rounded = true))
        if (url.isBlank()) return
        executor.execute {
            val bmp = runCatching { loadSquareUrl(url, title, size, radiusPx) }
                .getOrDefault(applyShape(view.context, placeholder(title, size), rounded = true))
            view.post {
                if (view.tag === state) view.setImageBitmap(bmp)
            }
        }
    }

    /** 用离线抗锯齿掩膜 PNG 以 DST_IN 混合，保证真圆/圆角方形而非八边形近似。 */
    internal fun applyShape(context: Context, src: Bitmap, rounded: Boolean): Bitmap {
        val raw = if (rounded) {
            roundedMask ?: BitmapFactory.decodeResource(context.resources, R.drawable.rounded_mask)
                .also { roundedMask = it }
        } else {
            circleMask ?: BitmapFactory.decodeResource(context.resources, R.drawable.circle_mask)
                .also { circleMask = it }
        } ?: return src
        val mask = if (raw.width == src.width && raw.height == src.height) raw
        else Bitmap.createScaledBitmap(raw, src.width, src.height, true)
        val out = Bitmap.createBitmap(src.width, src.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        canvas.drawBitmap(src, 0f, 0f, null)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_IN)
        }
        canvas.drawBitmap(mask, 0f, 0f, paint)
        paint.xfermode = null
        if (mask !== raw) mask.recycle()
        return out
    }

    private fun shortClient() = Http.client.newBuilder()
        .connectTimeout(3, TimeUnit.SECONDS)
        .readTimeout(5, TimeUnit.SECONDS)
        .build()

    private fun readUrl(url: String, size: Int): Bitmap? = runCatching {
        val bytes = rawUrlBytes.get(url) ?: shortClient().newCall(
            okhttp3.Request.Builder().url(url).header("User-Agent", Http.UA).build()
        ).execute().use { it.body?.bytes() }?.also { raw ->
            if (raw.size <= rawUrlBytes.maxSize() / 4) rawUrlBytes.put(url, raw)
        } ?: return@runCatching null
        decode(bytes, size)
    }.getOrNull()

    /** 按目标显示像素解码：整数除法的 inSampleSize 由系统向下取 2 的幂，不会把高分辨率原图压成模糊小图。 */
    internal fun decode(bytes: ByteArray, size: Int): Bitmap? {
        val target = size.coerceIn(64, 960)
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        val scale = maxOf(1, minOf(bounds.outWidth / target, bounds.outHeight / target))
        val opts = BitmapFactory.Options().apply { inSampleSize = scale }
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
    }

    private fun readEmbedded(context: Context, uri: String, size: Int): Bitmap? {
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(context, Uri.parse(uri))
            retriever.embeddedPicture?.let { bytes -> decode(bytes, size) }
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
        paint.shader = LinearGradient(0f, 0f, size.toFloat(), size.toFloat(),
            androidx.core.content.ContextCompat.getColor(App.context, R.color.cover_placeholder_a),
            androidx.core.content.ContextCompat.getColor(App.context, R.color.cover_placeholder_b),
            Shader.TileMode.CLAMP)
        canvas.drawRect(0f, 0f, size.toFloat(), size.toFloat(), paint)
        paint.shader = null
        paint.color = androidx.core.content.ContextCompat.getColor(App.context, R.color.muted)
        paint.textSize = size * 0.46f
        paint.textAlign = Paint.Align.CENTER
        val ch = title.trim().take(1).ifEmpty { "♪" }
        val fm = paint.fontMetrics
        canvas.drawText(ch, size / 2f, size / 2f - (fm.ascent + fm.descent) / 2f, paint)
        return bmp
    }
}
