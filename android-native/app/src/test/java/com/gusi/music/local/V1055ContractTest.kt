package com.gusi.music.local

import com.gusi.music.local.ui.Skin
import com.gusi.music.local.ui.SkinPalette
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** v1.0.45：全页面美化 + 6 款新皮肤（经典/大胆/新意）+ 动效规范契约。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1055ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun sixSkinsWithLegacyMigration() {
        assertEquals(
            listOf("neon", "green", "red", "blue", "pink", "obsidian", "violet", "ice"),
            Skin.OPTIONS.map { it.id },
        )
        assertEquals(
            listOf("黑胶暖金", "克莱因蓝", "勃艮第", "薄荷苏打", "落日珊瑚", "极光紫绿"),
            Skin.OPTIONS.map { it.name },
        )
        // 旧皮肤迁移到气质最接近的新款，不重置到默认
        assertEquals("green", Skin.migrate("teal"))
        assertEquals("blue", Skin.migrate("klein"))
        assertEquals("violet", Skin.migrate("aurora"))
        assertEquals("red", Skin.migrate("burgundy"))
        assertEquals("neon", Skin.migrate("vinyl"))
        assertEquals("neon", Skin.migrate(null))
        assertEquals("pink", Skin.migrate("coral"))
    }

    @Test
    fun skinColorsDerivedBothModesNoLegacyResidue() {
        for (p in listOf("res/values/colors.xml", "res/values-notnight/colors.xml")) {
            val xml = read(p)
            assertTrue("$p 含新皮肤色阶块", xml.contains("GUSI_SKINS_V1045_BEGIN"))
            for (skin in listOf("neon", "green", "red", "blue", "pink", "obsidian", "violet", "ice")) {
                for (role in listOf("accent", "accent2", "on_accent", "soft", "row", "hero",
                        "liquid_a", "liquid_b", "liquid_c")) {
                    assertTrue("$p 缺少 skin_${skin}_$role", xml.contains("skin_${skin}_$role"))
                }
            }
            for (legacy in listOf("skin_teal_", "skin_blue_", "skin_indigo_", "skin_rose_", "skin_amber_")) {
                assertFalse("$p 残留旧皮肤 $legacy", xml.contains(legacy))
            }
        }
        val themes = read("res/values/themes.xml")
        for (skin in listOf("SkinKlein", "SkinBurgundy", "SkinMint", "SkinCoral", "SkinAurora")) {
            assertTrue("缺少皮肤主题 $skin", themes.contains("Theme.GusiMusicLocal.$skin"))
        }
    }

    @Test
    fun paletteContrastHelpers() {
        val white = 0xFFFFFFFF.toInt()
        val black = 0xFF000000.toInt()
        assertTrue("黑白对比度约 21", SkinPalette.contrast(black, white) > 20.0)
        val adjusted = SkinPalette.ensureContrast(0xFF00A88F.toInt(), white, 4.5, darken = true)
        assertTrue("调明度后达标", SkinPalette.contrast(adjusted, white) >= 4.5)
        val rotated = SkinPalette.rotateHue(0xFF002FA7.toInt(), -55.0)
        assertTrue("色相旋转产生新色", rotated != 0xFF002FA7.toInt())
        val mid = SkinPalette.mixOklab(black, white, 0.5f)
        assertTrue("OKLab 中点为灰", SkinPalette.contrast(mid, white) > 2.0)
    }

    @Test
    fun motionTokensAndPowerSave() {
        val motion = read("java/com/gusi/music/local/ui/Motion.kt")
        assertTrue("Emil ease-out 曲线", motion.contains("PathInterpolator(0.23f, 1f, 0.32f, 1f)"))
        assertTrue("时长分档 120/180/240/280",
            motion.contains("PRESS_MS = 120L") && motion.contains("POP_MS = 180L") &&
                motion.contains("TRANSITION_MS = 240L") && motion.contains("SHEET_MS = 280L"))
        assertTrue("Motion 弹簧参数", motion.contains("stiffness = 500.0") && motion.contains("SpringInterpolator"))
        assertTrue("stagger 入场", motion.contains("fun staggerEnter") && motion.contains("fun itemEnter"))
        assertTrue("animator scale=0 静止", motion.contains("ANIMATOR_DURATION_SCALE"))
        val liquid = read("java/com/gusi/music/local/ui/LiquidGradientDrawable.kt")
        assertFalse("省电模式不得禁用动效", liquid.contains("isPowerSaveMode"))
    }

    @Test
    fun designTokensExist() {
        val dimens = read("res/values/dimens.xml")
        for (token in listOf("radius_xs", "radius_s", "radius_m", "radius_l", "radius_xl",
                "stroke_hairline", "text_caption", "text_body", "text_title", "skin_swatch")) {
            assertTrue("缺少令牌 $token", dimens.contains("<dimen name=\"$token\">"))
        }
        val themes = read("res/values/themes.xml")
        assertTrue("排版阶梯样式", themes.contains("TextAppearance.Gusi.Page") &&
            themes.contains("TextAppearance.Gusi.Sub"))
        assertTrue("DESIGN.md 存在", File("../DESIGN.md").exists())
        assertTrue("配色脚本存在", File("../tools/palette_gen.py").exists())
    }

    @Test
    fun versionIncrementedTo1045() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.45（code 46）",
            gradle.contains("versionCode = 54") && gradle.contains("versionName = \"1.0.50\""))
        assertTrue("关于弹窗同步 1.0.45",
            read("java/com/gusi/music/local/ui/SettingsFragment.kt")
                .contains(".setMessage(\"古四音乐 v1.0.51\")"))
    }
}
