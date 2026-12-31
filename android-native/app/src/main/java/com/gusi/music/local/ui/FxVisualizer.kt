package com.gusi.music.local.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.util.AttributeSet
import android.view.View
import com.gusi.music.local.R
import com.gusi.music.local.playback.AudioFx
import kotlin.math.abs
import kotlin.math.max

/** 音效面板的实时频谱/均衡曲线可视化：网格坐标 + 12 段增益柱 + 青绿发光曲线。 */
class FxVisualizer @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0,
) : View(context, attrs, defStyleAttr) {

    private var bands = IntArray(AudioFx.BAND_COUNT)
    private var freqs = AudioFx.BAND_HZ.copyOf()
    private var minDb = -1500
    private var maxDb = 1500
    private var enabled = false

    private val accentColor = Skin.resolve(context, R.color.accent)
    private val accent2Color = Skin.resolve(context, R.color.accent2)
    private val gridPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Skin.resolve(context, R.color.fx_line)
        strokeWidth = 1f
    }
    private val axisPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = androidx.core.content.ContextCompat.getColor(context, R.color.muted)
        textSize = 22f
    }
    private val barPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val curvePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = accentColor
        strokeWidth = 4f
        setShadowLayer(14f, 0f, 0f, accentColor)
    }
    private val dotPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = accentColor
        setShadowLayer(10f, 0f, 0f, accentColor)
    }

    fun setLevels(values: IntArray, freqs: IntArray, range: IntArray, enabled: Boolean) {
        bands = values.copyOf()
        this.freqs = freqs.copyOf()
        minDb = range[0]
        maxDb = if (range[1] > range[0]) range[1] else range[0] + 1
        this.enabled = enabled
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0 || h <= 0) return
        val padX = 24f
        val padTop = 28f
        val padBottom = 34f
        val plotH = h - padTop - padBottom
        val plotW = w - padX * 2
        val midY = padTop + plotH / 2f

        // 背景微网格与中轴
        val rows = 6
        for (i in 0..rows) {
            val y = padTop + plotH * i / rows
            gridPaint.alpha = if (i == rows / 2) 160 else 80
            canvas.drawLine(padX, y, w - padX, y, gridPaint)
        }
        val cols = max(4, bands.size)
        for (i in 0..cols) {
            val x = padX + plotW * i / cols
            gridPaint.alpha = 70
            canvas.drawLine(x, padTop, x, padTop + plotH, gridPaint)
        }
        axisPaint.textAlign = Paint.Align.LEFT
        canvas.drawText("+${maxDb / 10} dB", padX, 20f, axisPaint)
        axisPaint.textAlign = Paint.Align.RIGHT
        canvas.drawText("${minDb / 10} dB", w - padX, 20f, axisPaint)

        val n = bands.size.coerceAtMost(AudioFx.BAND_COUNT).coerceAtLeast(1)
        val step = plotW / n
        val points = FloatArray(n * 2)
        for (i in 0 until n) {
            val level = bands[i].coerceIn(minDb, maxDb)
            val norm = (level - minDb).toFloat() / (maxDb - minDb)
            val cx = padX + step * (i + 0.5f)
            val y = padTop + plotH * (1f - norm)
            points[i * 2] = cx
            points[i * 2 + 1] = y

            val barW = step * 0.34f
            val top = if (enabled) y.coerceIn(padTop, padTop + plotH) else midY - 2f
            val bottom = if (level >= 0 || !enabled) midY else midY + (midY - top).coerceAtMost(plotH / 2f)
            barPaint.shader = LinearGradient(cx - barW / 2, padTop, cx + barW / 2, padTop + plotH,
                intArrayOf(accentColor, accent2Color), null, Shader.TileMode.CLAMP)
            barPaint.alpha = if (enabled) 150 else 45
            canvas.drawRoundRect(cx - barW / 2, minOf(top, bottom), cx + barW / 2, maxOf(top, bottom) + 2f,
                6f, 6f, barPaint)

            if (n <= 8 || i % 2 == 0 || i == n - 1) {
                axisPaint.textAlign = Paint.Align.CENTER
                axisPaint.alpha = 210
                val hz = freqs.getOrElse(i) { 0 }
                canvas.drawText(if (hz >= 1000) "${hz / 1000}k" else "$hz", cx, h - 10f, axisPaint)
            }
        }

        curvePaint.alpha = if (enabled) 255 else 70
        dotPaint.alpha = if (enabled) 255 else 70
        var prevX = points[0]
        var prevY = points[1]
        for (i in 1 until n) {
            val x = points[i * 2]
            val y = points[i * 2 + 1]
            val mid = (prevX + x) / 2f
            canvas.drawLine(prevX, prevY, mid, prevY, curvePaint)
            canvas.drawLine(mid, prevY, mid, y, curvePaint)
            canvas.drawLine(mid, y, x, y, curvePaint)
            prevX = x
            prevY = y
        }
        if (enabled) {
            for (i in 0 until n) {
                val dy = abs(points[i * 2 + 1] - midY)
                if (dy > 4f) canvas.drawCircle(points[i * 2], points[i * 2 + 1], 5f, dotPaint)
            }
        }
    }
}
