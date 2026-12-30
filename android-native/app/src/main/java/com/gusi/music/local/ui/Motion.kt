package com.gusi.music.local.ui

import android.content.Context
import android.provider.Settings
import android.view.View
import android.view.animation.DecelerateInterpolator
import android.view.animation.OvershootInterpolator

/**
 * v1.0.36 细腻微交互：按压回弹（Motion 阻尼弹簧思路）与弹层进入（Emil 缓出）。
 * 系统关闭动画时直接呈现静止态，不产生任何位移或透明度过渡。
 */
object Motion {
    private const val PRESS_MS = 140L
    private const val SPRING_MS = 240L
    private const val SHEET_MS = 280L

    fun enabled(context: Context): Boolean =
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f

    /** 轻量弹簧点按：表面先微缩再以 overshoot 回弹，标签与目标不动。 */
    fun springTap(view: View) {
        if (!enabled(view.context)) return
        view.animate().cancel()
        view.scaleX = 0.965f
        view.scaleY = 0.965f
        view.animate()
            .scaleX(1f).scaleY(1f)
            .setInterpolator(OvershootInterpolator(1.15f))
            .setDuration(SPRING_MS)
            .setStartDelay(0L)
            .start()
    }

    /** 按压开始时的即时反馈（140ms 缓出，可随时被打断）。 */
    fun pressDown(view: View) {
        if (!enabled(view.context)) return
        view.animate().cancel()
        view.animate().scaleX(0.965f).scaleY(0.965f)
            .setInterpolator(DecelerateInterpolator(1.4f))
            .setDuration(PRESS_MS).start()
    }

    /** 弹层 / 卡片进入：仅 transform 与 opacity，避免布局抖动。 */
    fun sheetEnter(view: View, offsetY: Float = 12f) {
        if (!enabled(view.context)) return
        view.animate().cancel()
        view.alpha = 0f
        view.translationY = offsetY
        view.animate().alpha(1f).translationY(0f)
            .setInterpolator(DecelerateInterpolator(1.6f))
            .setDuration(SHEET_MS).start()
    }
}
