package com.gusi.music.local.ui

import android.app.Activity
import android.graphics.Color
import android.os.Build
import android.view.View
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.gusi.music.local.R
import kotlin.math.roundToInt

/**
 * 全屏沉浸 + 多尺寸自适应壳层：隐藏顶部系统状态栏，内容 edge-to-edge 渲染，
 * 避免系统栏与应用文字叠加成叠影；同时按屏幕宽度居中约束内容最大宽度，
 * 使手机、7"/10" 平板、折叠屏、分屏窗口与横屏刘海/挖孔屏都保持合理排版。
 *
 * - 只隐藏顶部 statusBars，不隐藏底部 navigationBars（手势返回/Home 仍可用）；
 * - 顶部/左右/底部安全区由 WindowInsets 计算，刘海/挖孔、手势条、输入法互不遮挡；
 * - 窄屏（手机）内容满宽；宽屏（平板）内容居中限宽，避免列表项拉伸成超宽长条；
 * - `bottomInsetView` 用于把底部手势区交给底栏承载，保证底栏背景色连续延伸到屏幕底边；
 * - 配置重建或厂商 ROM 反复派发 insets 时，通过标记 + 防重入 + 值去重保证幂等，
 *   杜绝 setPadding ↔ globalLayout ↔ dispatchApplyWindowInsets 形成循环。
 */
object Fullscreen {

    data class Padding(val left: Int, val top: Int, val right: Int, val bottom: Int) {
        companion object {
            val ZERO = Padding(0, 0, 0, 0)
        }
    }

    /** 顶部安全留白：仅当顶部打孔横向覆盖 ≥ 视口一半（宽刘海/凹槽）时才做全宽下推；
     *  中央窄挖孔由两端对齐顶栏与页面自身 page_padding 避让，避免整屏顶部大片空白。 */
    fun topPaddingFor(cutoutTop: Int, topCutoutWidth: Int, viewportWidth: Int): Int =
        if (cutoutTop > 0 && viewportWidth > 0 && topCutoutWidth >= viewportWidth / 2) maxOf(0, cutoutTop) else 0

    /** 纯逻辑：顶部状态栏已隐藏，上留白按打孔横向覆盖范围判定；下留白取手势条/输入法/底刘海最大值。 */
    fun paddingFor(
        barsBottom: Int,
        imeBottom: Int,
        cutoutLeft: Int,
        cutoutTop: Int,
        cutoutRight: Int,
        cutoutBottom: Int,
        topCutoutWidth: Int = Int.MAX_VALUE,
        viewportWidth: Int = 1,
    ): Padding = Padding(
        left = maxOf(0, cutoutLeft),
        top = topPaddingFor(cutoutTop, topCutoutWidth, viewportWidth),
        right = maxOf(0, cutoutRight),
        bottom = bottomPaddingFor(barsBottom, imeBottom, cutoutBottom),
    )

    /** 顶部打孔包围盒的最大横向宽度；窄挖孔只占中央，宽刘海才需要全宽让位。 */
    private fun topCutoutWidth(insets: WindowInsetsCompat, viewportWidth: Int, left: Int, right: Int): Int {
        if (Build.VERSION.SDK_INT >= 29) {
            val rects = insets.toWindowInsets()?.displayCutout?.boundingRects
            if (!rects.isNullOrEmpty()) {
                return rects.filter { it.bottom > 0 && it.left < viewportWidth && it.right > 0 }
                    .maxOfOrNull { it.width() } ?: 0
            }
        }
        return if (maxOf(left, right) > 0) viewportWidth else 0
    }

    /** 底部安全留白：手势条、输入法与底部异形屏取最大值。 */
    fun bottomPaddingFor(barsBottom: Int, imeBottom: Int, cutoutBottom: Int): Int =
        maxOf(0, barsBottom, imeBottom, cutoutBottom)

    /** 水平安全区：同时避让刘海/挖孔与系统栏（横屏三键导航栏、车机侧边栏）。 */
    fun safeHorizontal(
        barsLeft: Int,
        cutoutLeft: Int,
        barsRight: Int,
        cutoutRight: Int,
    ): Padding = Padding(
        left = maxOf(0, barsLeft, cutoutLeft),
        top = 0,
        right = maxOf(0, barsRight, cutoutRight),
        bottom = 0,
    )

    /** 水平留白：既避开左右刘海/挖孔，又把宽屏内容约束在最大宽度内居中。 */
    fun horizontalPadding(
        viewportWidthPx: Int,
        maxContentWidthPx: Int,
        safeLeft: Int,
        safeRight: Int,
    ): Padding {
        val extra = ((viewportWidthPx - maxContentWidthPx) / 2f).roundToInt().coerceAtLeast(0)
        return Padding(
            left = maxOf(0, safeLeft, extra),
            top = 0,
            right = maxOf(0, safeRight, extra),
            bottom = 0,
        )
    }

    fun apply(activity: Activity, bottomInsetView: View? = null) {
        val window = activity.window
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false

        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.hide(WindowInsetsCompat.Type.statusBars())
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        // Apple HIG Layout：系统栏图标明暗跟随系统浅/深色（uiMode），避免浅色主题下手势条/状态栏反白
        val lightAppearance = (activity.resources.configuration.uiMode and
            android.content.res.Configuration.UI_MODE_NIGHT_MASK) !=
            android.content.res.Configuration.UI_MODE_NIGHT_YES
        controller.isAppearanceLightStatusBars = lightAppearance
        controller.isAppearanceLightNavigationBars = lightAppearance

        val root = window.decorView.findViewById<View>(android.R.id.content) ?: return
        if (root.getTag(R.id.fullscreen_insets_applied) == true) return
        root.setTag(R.id.fullscreen_insets_applied, true)

        val res = activity.resources
        val density = res.displayMetrics.density
        val maxWidthPx = res.getDimension(R.dimen.content_max_width).roundToInt()
        val baseNavBottom = bottomInsetView?.paddingBottom ?: 0
        var lastInsets: WindowInsetsCompat? = null
        var lastKey: String? = null
        var applying = false

        fun applyPadding(v: View, insets: WindowInsetsCompat) {
            if (applying) return
            applying = true
            try {
                lastInsets = insets
                val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
                val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
                val cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
                val widthPx = if (v.width > 0) v.width else (res.configuration.screenWidthDp * density).roundToInt()
                val safe = safeHorizontal(bars.left, cutout.left, bars.right, cutout.right)
                val horizontal = horizontalPadding(widthPx, maxWidthPx, safe.left, safe.right)
                val top = topPaddingFor(cutout.top, topCutoutWidth(insets, widthPx, cutout.left, cutout.right), widthPx)
                val bottom = bottomPaddingFor(bars.bottom, ime.bottom, cutout.bottom)
                val rootBottom = if (bottomInsetView != null) 0 else bottom
                val navBottom = if (bottomInsetView != null) baseNavBottom + bottom else 0
                // padding 值未变时不写 View，避免 globalLayout / insets 互相触发形成重入循环
                val key = "${horizontal.left}|$top|${horizontal.right}|$rootBottom|$navBottom"
                if (key == lastKey) return
                lastKey = key
                v.setPadding(horizontal.left, top, horizontal.right, rootBottom)
                bottomInsetView?.setPadding(
                    bottomInsetView.paddingLeft,
                    bottomInsetView.paddingTop,
                    bottomInsetView.paddingRight,
                    navBottom,
                )
            } finally {
                applying = false
            }
        }

        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            applyPadding(v, insets)
            WindowInsetsCompat.CONSUMED
        }
        // 首次回调时 content 可能尚未 layout（width=0），布局完成后按真实宽度重算居中留白
        root.viewTreeObserver.addOnGlobalLayoutListener {
            if (root.width > 0) lastInsets?.let { applyPadding(root, it) }
        }
        ViewCompat.requestApplyInsets(root)
    }
}
