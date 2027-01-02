package com.gusi.music.local.ui

import android.app.Activity
import android.content.Context
import android.util.TypedValue
import androidx.annotation.ColorRes
import com.gusi.music.local.App
import com.gusi.music.local.R

/**
 * 皮肤定版第四十二轮：6 款（霓虹电光默认/午夜唱片店/石墨曜石/青瓷釉/苔原苔藓/咖啡馆木纹）日夜成对（见 DESIGN.md 与 tools/palette_gen.py）。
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
        SkinOption("neon", "霓虹电光", 0xFF86BCF5.toInt(), 0xFF116D8B.toInt(), 0xFFD76EAF.toInt()),
        SkinOption("midnight", "午夜唱片店", 0xFF8E7CC3.toInt(), 0xFF5B5BD6.toInt(), 0xFFE8B04B.toInt()),
        SkinOption("graphite", "石墨曜石", 0xFFC7CCD4.toInt(), 0xFF8A8F98.toInt(), 0xFF4ECDC4.toInt()),
        SkinOption("celadon", "青瓷釉", 0xFFA3C4BC.toInt(), 0xFF5E8B7E.toInt(), 0xFFE3D5B8.toInt()),
        SkinOption("moss", "苔原苔藓", 0xFFA8C686.toInt(), 0xFF6B8F4E.toInt(), 0xFFE8DCC3.toInt()),
        SkinOption("cafe", "咖啡馆木纹", 0xFFC9A882.toInt(), 0xFFA67B5B.toInt(), 0xFF8FAE94.toInt()),
    )

    /** 旧皮肤 id 迁移：已选旧皮肤的用户映射到气质最接近的新款，不被重置到默认。 */
    private val LEGACY = mapOf(
        "green" to "moss", "mint" to "moss", "teal" to "moss",
        "red" to "cafe", "rose" to "cafe", "burgundy" to "cafe", "coral" to "cafe", "pink" to "neon",
        "blue" to "midnight", "klein" to "midnight", "indigo" to "midnight", "violet" to "midnight", "aurora" to "midnight",
        "obsidian" to "graphite", "ice" to "celadon", "vinyl" to "cafe", "amber" to "cafe",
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
        "midnight" -> R.style.Theme_GusiMusicLocal_SkinMidnight
        "graphite" -> R.style.Theme_GusiMusicLocal_SkinGraphite
        "celadon" -> R.style.Theme_GusiMusicLocal_SkinCeladon
        "moss" -> R.style.Theme_GusiMusicLocal_SkinMoss
        "cafe" -> R.style.Theme_GusiMusicLocal_SkinCafe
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
