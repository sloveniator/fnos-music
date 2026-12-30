package com.gusi.music.local.ui

import android.animation.ValueAnimator
import android.content.Context
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Shader
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.Drawable
import android.graphics.drawable.LayerDrawable
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.TypedValue
import android.view.View
import android.view.animation.LinearInterpolator
import com.gusi.music.local.R
import kotlin.math.cos
import kotlin.math.sin

/**
 * Paper Shaders「MeshGradient」的轻量 Android 实现：三枚低频漂移柔光斑，
 * 24fps 上限、离屏/后台/省电/系统关闭动画时自动停在静止帧（Taste Skill：检查静止态）。
 * 仅作为独立氛围背景，文字与控件绘制在其上层，不遮挡内容。
 */
class LiquidGradientDrawable(
    context: Context,
    private val liquidColors: IntArray,
    private val dark: Boolean,
    private val maxAlpha: Float = 0.28f,
) : Drawable() {

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private var phase = 0.0
    private var lastInvalidate = 0L
    private var animator: ValueAnimator? = null
    private var visible = true
    private val enabled: Boolean = run {
        val scale = Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
        scale > 0f && pm?.isPowerSaveMode != true
    }

    override fun draw(canvas: Canvas) {
        val w = bounds.width().toFloat()
        val h = bounds.height().toFloat()
        if (w <= 0 || h <= 0 || liquidColors.isEmpty()) return
        val blobs = arrayOf(
            floatArrayOf(0.28f + 0.11f * cos(phase).toFloat(), 0.30f + 0.10f * sin(phase * 0.8).toFloat(), 0.62f),
            floatArrayOf(0.74f + 0.10f * cos(phase * 0.75 + 1.4).toFloat(), 0.68f + 0.12f * sin(phase * 0.9 + 0.5).toFloat(), 0.58f),
            floatArrayOf(0.56f + 0.13f * sin(phase * 0.6 + 1.2).toFloat(), 0.22f + 0.09f * cos(phase * 1.1).toFloat(), 0.48f),
        )
        val alphas = floatArrayOf(0.46f, 0.40f, 0.32f)
        canvas.save()
        if (dark) paint.xfermode = android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.SCREEN)
        for (i in blobs.indices) {
            val b = blobs[i]
            val cx = b[0] * w; val cy = b[1] * h; val rad = b[2] * maxOf(w, h)
            val c = liquidColors[i % liquidColors.size]
            val a = (alphas[i] * maxAlpha / 0.28f).coerceIn(0f, 0.6f)
            paint.shader = RadialGradient(cx, cy, rad,
                intArrayOf(withAlpha(c, a), withAlpha(c, a * 0.34f), withAlpha(c, 0f)),
                floatArrayOf(0f, 0.55f, 1f), Shader.TileMode.CLAMP)
            canvas.drawRect(0f, 0f, w, h, paint)
        }
        paint.shader = null
        paint.xfermode = null
        canvas.restore()
    }

    private fun withAlpha(color: Int, a: Float): Int =
        Color.argb((a * 255).toInt().coerceIn(0, 255), Color.red(color), Color.green(color), Color.blue(color))

    override fun setAlpha(alpha: Int) { paint.alpha = alpha; invalidateSelf() }
    override fun setColorFilter(colorFilter: android.graphics.ColorFilter?) { paint.colorFilter = colorFilter; invalidateSelf() }
    override fun getOpacity(): Int = android.graphics.PixelFormat.TRANSLUCENT

    override fun setVisible(visible: Boolean, restart: Boolean): Boolean {
        val changed = super.setVisible(visible, restart)
        this.visible = visible
        if (visible) start() else stop()
        return changed
    }

    override fun onBoundsChange(bounds: android.graphics.Rect) {
        super.onBoundsChange(bounds)
        invalidateSelf() // 动画启动前先呈现静止柔光帧
    }

    fun start() {
        if (!enabled || !visible || animator != null) return
        animator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 16000L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener { a ->
                phase = a.animatedFraction * 2.0 * Math.PI
                val now = SystemClock.uptimeMillis()
                if (now - lastInvalidate >= 42L) { // 24fps 上限
                    lastInvalidate = now
                    invalidateSelf()
                }
            }
            start()
        }
    }

    fun stop() {
        animator?.cancel()
        animator = null
    }
}

/** 将一色派生的液态柔光叠在页面背景层：文字与控件始终绘制在其上层。 */
object LiquidBackdrop {
    fun apply(context: Context, target: View): LiquidGradientDrawable? {
        val tv = TypedValue()
        fun resolve(attr: Int, fallback: Int): Int =
            if (context.theme.resolveAttribute(attr, tv, true)) tv.data else fallback
        val dark = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK ==
            Configuration.UI_MODE_NIGHT_YES
        val base = resolve(R.attr.gusiAccent, context.getColor(R.color.accent))
        val palette = SkinPalette.derive(base, dark)
        val colors = intArrayOf(
            resolve(R.attr.gusiLiquidA, palette.liquidA),
            resolve(R.attr.gusiLiquidB, palette.liquidB),
            resolve(R.attr.gusiLiquidC, palette.liquidC),
        )
        val liquid = LiquidGradientDrawable(context, colors, dark, if (dark) 0.24f else 0.16f)
        val bg = resolve(android.R.attr.colorBackground, context.getColor(R.color.bg))
        target.background = LayerDrawable(arrayOf(ColorDrawable(bg), liquid))
        return liquid
    }
}
