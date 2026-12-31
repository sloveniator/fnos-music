package com.gusi.music.local.ui

import android.app.Activity
import android.content.Context
import android.util.TypedValue
import androidx.annotation.ColorRes
import com.gusi.music.local.App
import com.gusi.music.local.R

/**
 * 皮肤选项 v1.0.45：6 款经典/大胆/新意配色（见 DESIGN.md 与 tools/palette_gen.py）。
 * swatch 三色为液态渐变色卡（liquid_a/accent/liquid_c），设置页以多色渐变呈现而非单色圆点。
 * 仅改变强调色系，系统浅/深色（uiMode）仍独立生效。
 */
data class SkinOption(
    val id: String,
    val name: String,
    val swatch: Int,
    val swatch2: Int,
    val swatch3: Int,
)

object Skin {
    const val PREF_KEY = "skin"
    const val DEFAULT_ID = "vinyl"

    val OPTIONS = listOf(
        SkinOption("vinyl", "黑胶暖金", 0xFFE8A683.toInt(), 0xFF8A5A00.toInt(), 0xFFE9CCA2.toInt()),
        SkinOption("klein", "克莱因蓝", 0xFF1ED1CE.toInt(), 0xFF002FA7.toInt(), 0xFF9B8BFA.toInt()),
        SkinOption("burgundy", "勃艮第", 0xFFF09BB0.toInt(), 0xFF6E1423.toInt(), 0xFFF8C5A4.toInt()),
        SkinOption("mint", "薄荷苏打", 0xFF5DC9DF.toInt(), 0xFF157665.toInt(), 0xFF99E1D9.toInt()),
        SkinOption("coral", "落日珊瑚", 0xFFFD93A7.toInt(), 0xFFB63506.toInt(), 0xFFFFBFB5.toInt()),
        SkinOption("aurora", "极光紫绿", 0xFF59D754.toInt(), 0xFF6B3AE7.toInt(), 0xFF35EFD9.toInt()),
    )

    /** 旧皮肤 id 迁移：已选旧皮肤的用户映射到气质最接近的新款，不被重置到默认。 */
    private val LEGACY = mapOf(
        "teal" to "mint",       // 青绿 -> 薄荷苏打
        "blue" to "klein",      // 谷歌蓝 -> 克莱因蓝
        "indigo" to "aurora",   // 靛紫 -> 极光紫绿
        "rose" to "burgundy",   // 玫瑰 -> 勃艮第
        "amber" to "vinyl",     // 琥珀 -> 黑胶暖金
    )

    fun migrate(id: String?): String = when {
        id == null -> DEFAULT_ID
        OPTIONS.any { it.id == id } -> id
        else -> LEGACY[id] ?: DEFAULT_ID
    }

    fun current(): String {
        val raw = App.prefs().getString(PREF_KEY, DEFAULT_ID)
        val id = migrate(raw)
        if (id != raw) App.prefs().edit().putString(PREF_KEY, id).apply()
        return id
    }

    fun themeRes(id: String = current()): Int = when (migrate(id)) {
        "klein" -> R.style.Theme_GusiMusicLocal_SkinKlein
        "burgundy" -> R.style.Theme_GusiMusicLocal_SkinBurgundy
        "mint" -> R.style.Theme_GusiMusicLocal_SkinMint
        "coral" -> R.style.Theme_GusiMusicLocal_SkinCoral
        "aurora" -> R.style.Theme_GusiMusicLocal_SkinAurora
        else -> R.style.Theme_GusiMusicLocal // vinyl 为基主题
    }

    /** 在 Activity.super.onCreate 之前调用，使全部 ?attr/gusi* 解析到所选皮肤。 */
    fun apply(activity: Activity) = activity.setTheme(themeRes())

    fun select(id: String) {
        if (OPTIONS.any { it.id == id }) App.prefs().edit().putString(PREF_KEY, id).apply()
    }

    /** 将强调色资源 id 动态解析到当前皮肤主题属性；非强调色直接返回原色。 */
    fun resolve(context: Context, @ColorRes resId: Int): Int {
        val attr = when (resId) {
            R.color.accent -> R.attr.gusiAccent
            R.color.accent2 -> R.attr.gusiAccent2
            R.color.accent_soft -> R.attr.gusiAccentSoft
            R.color.row_selected -> R.attr.gusiRowSelected
            R.color.hero_start -> R.attr.gusiHeroStart
            R.color.fx_chip_on -> R.attr.gusiFxChipOn
            R.color.fx_line -> R.attr.gusiFxLine
            R.color.fx_thumb_ring -> R.attr.gusiFxThumbRing
            R.color.on_accent -> R.attr.gusiToneOnPrimary
            else -> 0
        }
        if (attr == 0) return context.getColor(resId)
        val tv = TypedValue()
        return if (context.theme.resolveAttribute(attr, tv, true)) tv.data else context.getColor(resId)
    }
}
