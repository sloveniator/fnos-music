package com.gusi.music.local.ui

import android.app.Activity
import android.content.Context
import android.util.TypedValue
import androidx.annotation.ColorRes
import com.gusi.music.local.App
import com.gusi.music.local.R

/** 皮肤选项：仅改变强调色系，系统浅/深色（uiMode）仍独立生效。 */
data class SkinOption(val id: String, val name: String, val swatch: Int)

object Skin {
    const val PREF_KEY = "skin"

    val OPTIONS = listOf(
        SkinOption("teal", "青绿", 0xFF00695C.toInt()),
        SkinOption("blue", "谷歌蓝", 0xFF175CD3.toInt()),
        SkinOption("indigo", "靛紫", 0xFF3949AB.toInt()),
        SkinOption("rose", "玫瑰", 0xFFB3265A.toInt()),
        SkinOption("amber", "琥珀", 0xFF8A4B00.toInt()),
    )

    fun current(): String {
        val id = App.prefs().getString(PREF_KEY, "teal") ?: "teal"
        return if (OPTIONS.any { it.id == id }) id else "teal"
    }

    fun themeRes(id: String = current()): Int = when (id) {
        "blue" -> R.style.Theme_GusiMusicLocal_SkinBlue
        "indigo" -> R.style.Theme_GusiMusicLocal_SkinIndigo
        "rose" -> R.style.Theme_GusiMusicLocal_SkinRose
        "amber" -> R.style.Theme_GusiMusicLocal_SkinAmber
        else -> R.style.Theme_GusiMusicLocal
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
            else -> 0
        }
        if (attr == 0) return context.getColor(resId)
        val tv = TypedValue()
        return if (context.theme.resolveAttribute(attr, tv, true)) tv.data else context.getColor(resId)
    }
}
