package com.gusi.music.local.ui

import android.graphics.Color
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.cbrt
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.round
import kotlin.math.sin

/**
 * 一色派生整套配色（OKLab / Chroma.js 同族算法）。
 * 与 tools/oklab-palette.mjs 使用同一组 OKLab 矩阵、明度阶梯与 WCAG 对比度选择，
 * 使网页三入口与 Android 端可由同一个品牌基色复现整套色阶与液态渐变三色。
 */
object SkinPalette {
    data class Palette(
        val ramp: Map<Int, Int>,
        val primary: Int,
        val primaryHover: Int,
        val onPrimary: Int,
        val container: Int,
        val onContainer: Int,
        val liquidA: Int,
        val liquidB: Int,
        val liquidC: Int,
        val primaryContrast: Double,
    )

    private val TONES = listOf(
        50 to 0.975, 100 to 0.940, 200 to 0.875, 300 to 0.790, 400 to 0.690,
        500 to 0.590, 600 to 0.500, 700 to 0.420, 800 to 0.330, 900 to 0.250, 950 to 0.180,
    )

    private fun clamp(v: Double, lo: Double, hi: Double) = max(lo, min(hi, v))
    private fun srgbToLinear(c: Int): Double {
        val x = c / 255.0
        return if (x <= 0.04045) x / 12.92 else ((x + 0.055) / 1.055).pow(2.4)
    }
    private fun linearToSrgb(x: Double): Int {
        val c = if (x <= 0.0031308) 12.92 * x else 1.055 * x.pow(1.0 / 2.4) - 0.055
        return clamp(round(c * 255.0), 0.0, 255.0).toInt()
    }
    private fun rgbToOklab(rgb: IntArray): DoubleArray {
        val l = cbrt(0.4122214708 * srgbToLinear(rgb[0]) + 0.5363325363 * srgbToLinear(rgb[1]) + 0.0514459929 * srgbToLinear(rgb[2]))
        val m = cbrt(0.2119034982 * srgbToLinear(rgb[0]) + 0.6806995451 * srgbToLinear(rgb[1]) + 0.1073969566 * srgbToLinear(rgb[2]))
        val s = cbrt(0.0883024619 * srgbToLinear(rgb[0]) + 0.2817188376 * srgbToLinear(rgb[1]) + 0.6299787005 * srgbToLinear(rgb[2]))
        return doubleArrayOf(
            0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
        )
    }
    private fun oklabToRgb(L: Double, a: Double, b: Double): IntArray {
        val l_ = L + 0.3963377774 * a + 0.2158037573 * b
        val m_ = L - 0.1055613458 * a - 0.0638541728 * b
        val s_ = L - 0.0894841775 * a - 1.2914855480 * b
        val l = l_ * l_ * l_
        val m = m_ * m_ * m_
        val s = s_ * s_ * s_
        return intArrayOf(
            linearToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
            linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
            linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
        )
    }
    private fun tone(L: Double, a: Double, b: Double, chromaScale: Double = 1.0): IntArray {
        var ca = a * chromaScale
        var cb = b * chromaScale
        var rgb = oklabToRgb(L, ca, cb)
        for (i in 0 until 24) {
            if (rgb[0] in 0..255 && rgb[1] in 0..255 && rgb[2] in 0..255) break
            ca *= 0.92; cb *= 0.92
            rgb = oklabToRgb(L, ca, cb)
        }
        return intArrayOf(clamp(rgb[0].toDouble(), 0.0, 255.0).toInt(),
            clamp(rgb[1].toDouble(), 0.0, 255.0).toInt(), clamp(rgb[2].toDouble(), 0.0, 255.0).toInt())
    }
    private fun argb(rgb: IntArray): Int = Color.rgb(rgb[0], rgb[1], rgb[2])

    fun relativeLuminance(color: Int): Double {
        val r = srgbToLinear(Color.red(color))
        val g = srgbToLinear(Color.green(color))
        val b = srgbToLinear(Color.blue(color))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    fun contrast(a: Int, b: Int): Double {
        val l1 = relativeLuminance(a); val l2 = relativeLuminance(b)
        return (maxOf(l1, l2) + 0.05) / (minOf(l1, l2) + 0.05)
    }
    fun pickInk(bg: Int): Int {
        val white = Color.WHITE; val dark = Color.rgb(17, 27, 25)
        return if (contrast(bg, white) >= contrast(bg, dark)) white else dark
    }

    fun derive(baseArgb: Int, dark: Boolean): Palette {
        val lab = rgbToOklab(intArrayOf(Color.red(baseArgb), Color.green(baseArgb), Color.blue(baseArgb)))
        val hue = atan2(lab[2], lab[1])
        val c = hypot(lab[1], lab[2])
        val ramp = LinkedHashMap<Int, Int>(TONES.size)
        for ((name, L) in TONES) {
            val scale = when (name) {
                50, 950 -> 0.42
                100, 900 -> 0.72
                else -> 1.0
            }
            ramp[name] = argb(tone(L, c * cos(hue), c * sin(hue), scale))
        }
        // 保留已满足 WCAG 的品牌原色，否则退回同色阶达标明度（与 tools/oklab-palette.mjs 一致）
        val baseRgb = intArrayOf(Color.red(baseArgb), Color.green(baseArgb), Color.blue(baseArgb))
        val refSurface = if (dark) Color.rgb(16, 22, 23) else Color.WHITE
        val primary = if (contrast(baseArgb, refSurface) >= 4.5) argb(baseRgb)
            else ramp[if (dark) 300 else 700]!!
        val primaryHover = ramp[if (dark) 200 else 800]!!
        val container = ramp[if (dark) 900 else 100]!!
        val liquidA = argb(tone(0.78, c * cos(hue - 0.42) * 0.85, c * sin(hue - 0.42) * 0.85))
        val liquidB = argb(tone(0.72, c * cos(hue + 0.48) * 0.90, c * sin(hue + 0.48) * 0.90))
        val liquidC = argb(tone(0.86, c * cos(hue + 0.06) * 0.62, c * sin(hue + 0.06) * 0.62))
        val onPrimary = pickInk(primary)
        return Palette(ramp, primary, primaryHover, onPrimary, container, pickInk(container),
            liquidA, liquidB, liquidC, contrast(primary, onPrimary))
    }

    /** OKLCh 色相旋转（Chroma lch 色相环绕同思路）：accent2/liquid 副色相派生。 */
    fun rotateHue(argb: Int, degrees: Double, lightness: Double? = null, chromaScale: Double = 1.0): Int {
        val lab = rgbToOklab(intArrayOf(Color.red(argb), Color.green(argb), Color.blue(argb)))
        val hue = atan2(lab[2], lab[1]) + Math.toRadians(degrees)
        val c = hypot(lab[1], lab[2]) * chromaScale
        return argb(tone(lightness ?: lab[0], c * cos(hue), c * sin(hue)))
    }

    /** 调明度到达标（palette_gen.py 同算法）：对背景对比度不足时步进 L 直至 >= floor。 */
    fun ensureContrast(argb: Int, background: Int, floor: Double = 4.5, darken: Boolean): Int {
        if (contrast(argb, background) >= floor) return argb
        val lab = rgbToOklab(intArrayOf(Color.red(argb), Color.green(argb), Color.blue(argb)))
        var l = lab[0]
        repeat(80) {
            l += if (darken) -0.01 else 0.01
            if (l < 0.08 || l > 0.97) return argb(tone(l.coerceIn(0.08, 0.97), lab[1], lab[2]))
            val c = argb(tone(l, lab[1], lab[2]))
            if (contrast(c, background) >= floor) return c
        }
        return argb(tone(l, lab[1], lab[2]))
    }

    /** OKLab 逐分量插值（Chroma mode('oklab')）：颜色过渡不用 RGB 直线穿灰区。 */
    fun mixOklab(from: Int, to: Int, fraction: Float): Int {
        val a = rgbToOklab(intArrayOf(Color.red(from), Color.green(from), Color.blue(from)))
        val b = rgbToOklab(intArrayOf(Color.red(to), Color.green(to), Color.blue(to)))
        val f = fraction.coerceIn(0f, 1f).toDouble()
        return argb(tone(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f))
    }
}
