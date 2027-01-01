package com.gusi.music.local.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.provider.Settings
import android.util.AttributeSet
import android.util.TypedValue
import androidx.appcompat.widget.AppCompatSeekBar
import com.gusi.music.local.R
import kotlin.math.sin

/**
 * 波形进度（第八轮）：迷你与全屏共用同一波形语言，与网页端 mask 波形同构——
 * 确定性伪波形柱（同曲一致的柱高序列）、已播霓虹双色渐变+辉光、未播低透明、
 * 播放头白色光线、播放中呼吸微动画（省电常开；系统动画缩放为 0 时静止）。
 * 继承 AppCompatSeekBar，拖动/seek/无障碍语义与既有 SeekBar 完全一致。
 */
class WaveSeekBar @JvmOverloads constructor(
    context: Context, attrs: AttributeSet? = null, defStyleAttr: Int = androidx.appcompat.R.attr.seekBarStyle
) : AppCompatSeekBar(context, attrs, defStyleAttr) {

    private val barPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val headPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val rect = RectF()
    private var phase = 0f
    private var animating = false

    /** 与网页 --wave-mask 相同的 27 柱高序列（36 单位高），确定性伪波形。 */
    private val heights = floatArrayOf(
        10f, 16f, 22f, 14f, 26f, 18f, 30f, 20f, 12f, 24f, 32f, 17f, 27f,
        13f, 21f, 29f, 15f, 25f, 11f, 19f, 28f, 16f, 23f, 31f, 14f, 20f, 12f
    )

    private fun attrColor(attr: Int, fallback: Int): Int {
        val tv = TypedValue()
        return if (context.theme.resolveAttribute(attr, tv, true)) tv.data else fallback
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        val scale = Settings.Global.getFloat(
            context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f
        )
        animating = scale != 0f
        if (animating) postInvalidateOnAnimation()
    }

    override fun onDetachedFromWindow() {
        animating = false
        super.onDetachedFromWindow()
    }

    override fun onDraw(canvas: Canvas) {
        val w = width - paddingLeft - paddingRight
        val h = height.toFloat()
        if (w <= 0 || h <= 0) return
        val accent = attrColor(R.attr.gusiAccent, Color.CYAN)
        val accent2 = attrColor(R.attr.gusiAccent2, Color.MAGENTA)
        val ratio = if (max > 0) progress.toFloat() / max else 0f
        val playedX = paddingLeft + w * ratio
        // 呼吸：辉光 alpha 随正弦相位微变，只动 alpha 不动几何
        val breathe = if (animating) (0.82f + 0.18f * sin(phase)) else 1f
        val slot = 6f * resources.displayMetrics.density
        val barW = 3.4f * resources.displayMetrics.density
        var x = paddingLeft.toFloat()
        var i = 0
        while (x + barW <= paddingLeft + w + 1f) {
            val bh = heights[i % heights.size] / 36f * h
            val top = (h - bh) / 2f
            rect.set(x, top, x + barW, top + bh)
            if (x + barW / 2f <= playedX) {
                val t = if (w > 0) (x - paddingLeft) / w else 0f
                barPaint.shader = LinearGradient(
                    paddingLeft.toFloat(), 0f, (paddingLeft + w).toFloat(), 0f,
                    accent, accent2, Shader.TileMode.CLAMP
                )
                barPaint.alpha = (255 * breathe).toInt().coerceIn(0, 255)
                barPaint.setShadowLayer(6f * resources.displayMetrics.density, 0f, 0f, accent)
                @Suppress("UNUSED_EXPRESSION") t
            } else {
                barPaint.shader = null
                barPaint.color = accent
                barPaint.alpha = 64
                barPaint.clearShadowLayer()
            }
            canvas.drawRoundRect(rect, barW / 2f, barW / 2f, barPaint)
            x += slot; i++
        }
        // 播放头白色光线
        headPaint.color = Color.WHITE
        headPaint.alpha = 242
        headPaint.setShadowLayer(8f * resources.displayMetrics.density, 0f, 0f, accent)
        val headH = h * if (isPressed) 0.98f else 0.86f
        rect.set(playedX - 1.5f, (h - headH) / 2f, playedX + 1.5f, (h + headH) / 2f)
        canvas.drawRoundRect(rect, 1.5f, 1.5f, headPaint)
        if (animating) {
            phase += 0.045f
            postInvalidateOnAnimation()
        }
    }
}
