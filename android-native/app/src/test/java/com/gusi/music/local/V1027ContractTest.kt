package com.gusi.music.local

import androidx.core.content.ContextCompat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File

/** v1.0.36：Apple HIG Layout 双主题（网页三入口 + Android 浅/深色自动切换）契约。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1027ContractTest {

    private fun web(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    @Test
    fun webEntriesUseAppleSemanticTokensAndAutoLightDark() {
        val entries = listOf("ui/app/assets/app.css", "ui/dist/assets/admin.css", "ui/share/share.css")
        entries.forEach { path ->
            val css = web(path)
            assertTrue("$path 浅色语义令牌", css.contains(":root {") && css.contains("--bg: #F2F2F7"))
            assertTrue("$path 深色自动切换", css.contains("@media (prefers-color-scheme: dark)"))
            assertTrue("$path 玻璃材质与分组圆角",
                css.contains("backdrop-filter: blur(") && css.contains("--radius-group"))
            assertTrue("$path 安全区变量", css.contains("env(safe-area-inset-"))
            assertTrue("$path 44px 触控热区", css.contains("44px"))
        }
        listOf("ui/app/index.html", "ui/dist/index.html").forEach { path ->
            val html = web(path)
            assertTrue("$path 双 theme-color 声明",
                html.contains("media=\"(prefers-color-scheme: light)\"") &&
                    html.contains("media=\"(prefers-color-scheme: dark)\""))
        }
        assertTrue("消费者端保留减弱动效支持",
            web("ui/app/assets/app.css").contains("@media (prefers-reduced-motion: reduce)"))
        assertTrue("manifest 主题色同步浅色",
            web("ui/app/manifest.json").contains("\"theme_color\": \"#F2F2F7\""))
    }

    @Test
    fun androidLightDarkPalettesAreCompleteAndAccessible() {
        val res = File("src/main/res")
        val dark = File(res, "values/colors.xml").readText(Charsets.UTF_8)
        val light = File(res, "values-notnight/colors.xml").readText(Charsets.UTF_8)
        fun names(s: String): Set<String> = Regex("""<color name="([^"]+)">""").findAll(s)
            .map { it.groupValues[1] }.toSet()
        assertEquals("浅/深色配色令牌集合一致", names(dark), names(light))

        fun color(s: String, name: String): Int = Regex("""<color name="$name">#FF([0-9A-Fa-f]{6})</color>""")
            .find(s)?.groupValues?.get(1)?.toInt(16) ?: error("缺少配色令牌 $name")
        fun lum(c: Int): Double {
            fun ch(v: Int): Double {
                val x = v / 255.0
                return if (x <= 0.03928) x / 12.92 else Math.pow((x + 0.055) / 1.055, 2.4)
            }
            return 0.2126 * ch(c shr 16 and 0xFF) + 0.7152 * ch(c shr 8 and 0xFF) + 0.0722 * ch(c and 0xFF)
        }
        fun contrast(a: Int, b: Int): Double = (maxOf(lum(a), lum(b)) + 0.05) / (minOf(lum(a), lum(b)) + 0.05)
        assertTrue("浅色主文字/卡片对比度不足", contrast(color(light, "text_main"), color(light, "card")) >= 4.5)
        assertTrue("浅色次要文字/卡片对比度不足", contrast(color(light, "muted"), color(light, "card")) >= 4.5)
        assertTrue("浅色强调色/浅底对比度不足", contrast(color(light, "accent"), color(light, "card")) >= 4.5)
        assertTrue("浅色强调色/强调软底对比度不足", contrast(color(light, "accent"), color(light, "accent_soft")) >= 4.5)
        assertTrue("深色强调色/强调软底对比度不足", contrast(color(dark, "accent"), color(dark, "accent_soft")) >= 4.5)

        // 所有自定义背景 drawable 均使用语义令牌，不再硬编码深色底
        val locked = setOf("bg_fx_button.xml", "bg_fx_card.xml", "bg_fx_chip.xml", "bg_fx_chip_on.xml",
            "bg_fx_panel.xml", "bg_fx_thumb.xml", "bg_row_selected.xml", "bg_song_check_off.xml")
        locked.forEach { name ->
            val xml = File(res, "drawable/$name").readText(Charsets.UTF_8)
            assertFalse("$name 不得硬编码深色", Regex("""#[0-9A-Fa-f]{6,8}""").containsMatchIn(xml))
        }
    }

    @Test
    fun systemBarsFollowUiMode() {
        val src = File("src/main/java/com/gusi/music/local/ui/Fullscreen.kt").readText(Charsets.UTF_8)
        assertTrue("系统栏明暗跟随 uiMode",
            src.contains("UI_MODE_NIGHT_MASK") &&
                src.contains("isAppearanceLightStatusBars") &&
                src.contains("isAppearanceLightNavigationBars"))
    }

    @Test
    fun notNightQualifierResolvesLightBackground() {
        val ctx = RuntimeEnvironment.getApplication()
        assertEquals(0xFFF2F2F7.toInt(), ContextCompat.getColor(ctx, R.color.bg))
        assertEquals(0xFF8A5A00.toInt(), ContextCompat.getColor(ctx, R.color.accent)) // v1.0.45 默认皮肤黑胶暖金
    }

    @Test
    fun versionIncrementedTo1027() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.42（code 40）",
            gradle.contains("versionCode = 52") && gradle.contains("versionName = \"1.0.50\""))
        assertTrue("关于弹窗同步 1.0.42",
            File("src/main/java/com/gusi/music/local/ui/SettingsFragment.kt").readText(Charsets.UTF_8)
                .contains(".setMessage(\"古四音乐 v1.0.51\")"))
    }
}
