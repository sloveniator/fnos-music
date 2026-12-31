package com.gusi.music.local.ui

import android.content.Context
import android.provider.Settings
import android.view.MotionEvent
import android.view.View
import android.view.animation.Interpolator
import android.view.animation.PathInterpolator
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * 动效规范 v1.0.45（参考项目原生落点，详见 DESIGN.md）：
 * - Emil Design Engineering：UI 动效 <300ms、进/出 ease-out cubic-bezier(0.23,1,0.32,1)、
 *   永不用 ease-in、按压瞬间反馈 scale 0.97、入场 scale 0.95+alpha（永不 scale 0）、
 *   一切可打断（新动画 cancel 旧动画并从当前呈现值起步）、高频操作不弹跳。
 * - Motion：弹簧 stiffness/damping/mass 语义，位移 stiffness 500/damping 25（ζ≈0.56）、
 *   缩放 stiffness 550 临界阻尼不弹；本项目无 dynamicanimation 依赖，用解析阻尼振荡
 *   插值器 [SpringInterpolator] 等价实现，不新增依赖。
 * - GSAP：stagger 非均匀递减延迟（30–80ms 步进、只前几项、总时长 <300ms、退出不 stagger）、
 *   timeline 位置参数思想落为绝对 startDelay 编排（禁止 postDelayed 链串动画）。
 * 系统关闭动画（animator scale=0）时全部静止呈现；省电模式不禁用动效（用户明确要求）。
 */
object Motion {
    // 时长分档（Emil）：按压 120 / 小浮层 180 / 下拉·转场 240 / 弹层 280，UI 上限 300ms
    const val PRESS_MS = 120L
    const val POP_MS = 180L
    const val TRANSITION_MS = 240L
    const val SHEET_MS = 280L

    /** Emil 强 ease-out：进/出场统一曲线。 */
    val easeOut: Interpolator = PathInterpolator(0.23f, 1f, 0.32f, 1f)

    /** Emil ease-in-out：屏内移动（如 Fragment 转场位移）。 */
    val easeInOut: Interpolator = PathInterpolator(0.77f, 0f, 0.175f, 1f)

    /** Motion 默认颜色/alpha tween 曲线 cubic-bezier(0.25,0.1,0.35,1)。 */
    val easeDefault: Interpolator = PathInterpolator(0.25f, 0.1f, 0.35f, 1f)

    /** Motion 位移弹簧：stiffness 500 / damping 25 / mass 1（ζ≈0.56，轻微过冲）。 */
    val springMove: Interpolator = SpringInterpolator(stiffness = 500.0, damping = 25.0)

    /** Motion 缩放弹簧：stiffness 550 / 临界阻尼（ζ=1，不弹）。 */
    val springScale: Interpolator = SpringInterpolator(stiffness = 550.0, damping = 2.0 * sqrt(550.0))

    fun enabled(context: Context): Boolean =
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f

    /** 轻量弹簧点按：先微缩至 0.97 再以弹簧回弹（点击时调用，可打断）。 */
    fun springTap(view: View) {
        if (!enabled(view.context)) return
        view.animate().cancel()
        view.scaleX = 0.97f
        view.scaleY = 0.97f
        view.animate()
            .scaleX(1f).scaleY(1f)
            .setInterpolator(springMove)
            .setDuration(TRANSITION_MS)
            .setStartDelay(0L)
            .start()
    }

    /** 按压开始即时反馈（120ms ease-out，可随时被打断）。 */
    fun pressDown(view: View) {
        if (!enabled(view.context)) return
        view.animate().cancel()
        view.animate().scaleX(0.97f).scaleY(0.97f)
            .setInterpolator(easeOut)
            .setDuration(PRESS_MS).start()
    }

    /** 按压释放：弹簧回 1.0，从当前呈现值起步。 */
    fun pressUp(view: View) {
        if (!enabled(view.context)) return
        view.animate().cancel()
        view.animate().scaleX(1f).scaleY(1f)
            .setInterpolator(springScale)
            .setDuration(POP_MS).start()
    }

    /**
     * 给可点击 View 装按压反馈（ACTION_DOWN 立即微缩，UP/CANCEL 弹簧回弹）。
     * 返回 false 不消费事件，原有 click/long-click 逻辑不变。
     */
    fun pressable(view: View) {
        view.setOnTouchListener { v, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> pressDown(v)
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> pressUp(v)
            }
            false
        }
    }

    /** 弹层 / 卡片进入：scale 0.95+alpha+微位移，仅 transform/opacity（Emil）。 */
    fun sheetEnter(view: View, offsetY: Float = 12f) {
        if (!enabled(view.context)) {
            view.alpha = 1f; view.translationY = 0f; view.scaleX = 1f; view.scaleY = 1f
            return
        }
        view.animate().cancel()
        view.alpha = 0f
        view.translationY = offsetY
        view.scaleX = 0.98f
        view.scaleY = 0.98f
        view.animate().alpha(1f).translationY(0f).scaleX(1f).scaleY(1f)
            .setInterpolator(easeOut)
            .setDuration(SHEET_MS).start()
    }

    /**
     * GSAP/Emil stagger 入场：只对前 [maxItems] 项、延迟递减非均匀、总延迟封顶，
     * 高频列表（切歌/滚动复用）不调用本函数。views 顺序即重要性顺序。
     */
    fun staggerEnter(views: List<View>, maxItems: Int = 8, offsetY: Float = 14f) {
        if (views.isEmpty()) return
        if (!enabled(views.first().context)) {
            views.forEach { it.alpha = 1f; it.translationY = 0f }
            return
        }
        var delay = 0L
        views.take(maxItems).forEachIndexed { i, view ->
            view.animate().cancel()
            view.alpha = 0f
            view.translationY = offsetY
            view.animate().alpha(1f).translationY(0f)
                .setInterpolator(easeOut)
                .setDuration(TRANSITION_MS)
                .setStartDelay(delay)
                .start()
            // 步进 45ms 起递减（45/38/32/27…），避免节拍器式均匀 stagger
            delay += (45L - i * 6L).coerceAtLeast(18L)
        }
    }

    /** 列表项首屏入场（GSAP stagger 单项版）：仅前 8 项、延迟递减，滚动复用不重播由调用方保证。 */
    fun itemEnter(view: View, position: Int) {
        if (position >= 8 || !enabled(view.context)) return
        var delay = 0L
        for (i in 0 until position) delay += (45L - i * 6L).coerceAtLeast(18L)
        view.animate().cancel()
        view.alpha = 0f
        view.translationY = 10f * view.resources.displayMetrics.density
        view.animate().alpha(1f).translationY(0f)
            .setInterpolator(easeOut)
            .setDuration(TRANSITION_MS)
            .setStartDelay(delay)
            .start()
    }

    /** Fragment/页面转场入场：淡入+8dp 上移，240ms ease-out（高频切 tab 保持克制）。 */
    fun pageEnter(view: View) {
        if (!enabled(view.context)) {
            view.alpha = 1f; view.translationY = 0f
            return
        }
        view.animate().cancel()
        view.alpha = 0f
        view.translationY = 8f * view.resources.displayMetrics.density
        view.animate().alpha(1f).translationY(0f)
            .setInterpolator(easeOut)
            .setDuration(TRANSITION_MS)
            .start()
    }
}

/**
 * Motion 弹簧的原生等价：二阶阻尼振荡阶跃响应 x(t)=1-e^(-ζωt)(cos ωd t + ζω/ωd·sin ωd t)，
 * ω=√(stiffness/mass)，ζ=damping/(2√(stiffness·mass))。ζ<1 过冲、ζ=1 临界、ζ>1 过阻尼。
 * 时间轴按 [settleMs] 归一（默认 240ms 内基本收敛，末端钳到 1 避免残余抖动）。
 */
class SpringInterpolator(
    stiffness: Double,
    damping: Double,
    mass: Double = 1.0,
    private val settleMs: Double = 240.0,
) : Interpolator {
    private val omega = sqrt(stiffness / mass)
    private val zeta = damping / (2.0 * sqrt(stiffness * mass))

    override fun getInterpolation(input: Float): Float {
        if (input <= 0f) return 0f
        if (input >= 1f) return 1f
        val t = input * settleMs / 1000.0
        val x = if (zeta < 1.0) {
            val wd = omega * sqrt(1.0 - zeta * zeta)
            1.0 - exp(-zeta * omega * t) * (cos(wd * t) + zeta * omega / wd * sin(wd * t))
        } else {
            1.0 - exp(-omega * t) * (1.0 + omega * t)
        }
        return x.toFloat()
    }
}
