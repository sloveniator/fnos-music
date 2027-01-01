package com.gusi.music.local.ui

import android.app.Activity
import android.content.Context
import android.util.TypedValue
import androidx.annotation.ColorRes
import com.gusi.music.local.App
import com.gusi.music.local.R

/**
 * 皮肤选项 v1.0.53：8 款霓虹系配色（霓虹电光默认/绿/红/蓝/粉/暗黑/紫外/冰银）（见 DESIGN.md 与 tools/palette_gen.py）。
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
    const val DEFAULT_ID = "neon"

    val OPTIONS = listOf(
        SkinOption("neon", "霓虹电光", 0xFF86BCF5.toInt(), 0xFF116D8B.toInt(), 0xFFCECAFD.toInt()),
        SkinOption("green", "霓虹绿", 0xFFA9C55E.toInt(), 0xFF10733B.toInt(), 0xFFEBCE88.toInt()),
        SkinOption("red", "霓虹红", 0xFFFD9C5D.toInt(), 0xFFC11829.toInt(), 0xFFFEC673.toInt()),
        SkinOption("blue", "电光蓝", 0xFF05CEE6.toInt(), 0xFF0057E7.toInt(), 0xFFA8D7FE.toInt()),
        SkinOption("pink", "霓虹粉", 0xFFEB8CFE.toInt(), 0xFFBB1367.toInt(), 0xFFCDCBFD.toInt()),
        SkinOption("obsidian", "暗黑曜石", 0xFFAFB8C3.toInt(), 0xFF454B57.toInt(), 0xFFCAD2D9.toInt()),
        SkinOption("violet", "紫外线", 0xFF27CDE7.toInt(), 0xFF7625F0.toInt(), 0xFF2DF2C5.toInt()),
        SkinOption("ice", "极光冰银", 0xFF82C4CE.toInt(), 0xFF37688E.toInt(), 0xFFAEDCD5.toInt()),
    )

    /** 旧皮肤 id 迁移：已选旧皮肤的用户映射到气质最接近的新款，不被重置到默认。 */
    private val LEGACY = mapOf(
        "vinyl" to "neon",      // 黑胶暖金 -> 霓虹电光（金色退场，默认继任）
        "klein" to "blue",      // 克莱因蓝 -> 电光蓝
        "burgundy" to "red",    // 勃艮第 -> 霓虹红
        "mint" to "green",      // 薄荷苏打 -> 霓虹绿
        "coral" to "pink",      // 落日珊瑚 -> 霓虹粉
        "aurora" to "violet",   // 极光紫绿 -> 紫外线
        "teal" to "green", "blue" to "blue", "indigo" to "violet",
        "rose" to "red", "amber" to "neon",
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
        "green" -> R.style.Theme_GusiMusicLocal_SkinGreen
        "red" -> R.style.Theme_GusiMusicLocal_SkinRed
        "blue" -> R.style.Theme_GusiMusicLocal_SkinBlue
        "pink" -> R.style.Theme_GusiMusicLocal_SkinPink
        "obsidian" -> R.style.Theme_GusiMusicLocal_SkinObsidian
        "violet" -> R.style.Theme_GusiMusicLocal_SkinViolet
        "ice" -> R.style.Theme_GusiMusicLocal_SkinIce
        else -> R.style.Theme_GusiMusicLocal // neon 为基主题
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
