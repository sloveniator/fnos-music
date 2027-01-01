package com.gusi.music.local

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.63 网页 / v1.0.53 Android 第八轮：霓虹皮肤体系（金色退场）+ 波形进度统一 + 启动图标补齐。 */
class V1064ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun neonSkinsDefaultAndMigration() {
        assertEquals(
            listOf("neon", "green", "red", "blue", "pink", "obsidian", "violet", "ice"),
            Skin.OPTIONS.map { it.id }
        )
        assertEquals("neon", Skin.migrate(null))
        assertEquals("neon", Skin.migrate("vinyl"))
        assertEquals("blue", Skin.migrate("klein"))
        assertEquals("red", Skin.migrate("burgundy"))
        assertEquals("green", Skin.migrate("mint"))
        assertEquals("pink", Skin.migrate("coral"))
        assertEquals("violet", Skin.migrate("aurora"))
        val js = root("ui/app/assets/app.js")
        assertTrue("默认霓虹 neon 无 data-skin", js.contains("const DEFAULT_SKIN = 'neon'") &&
            js.contains("if (valid === 'neon') delete document.documentElement.dataset.skin"))
        for (entry in listOf("ui/dist/assets/admin.js", "ui/share/share.js")) {
            assertTrue("$entry 迁移+显式皮肤列表", root(entry).contains("vinyl: 'neon'") &&
                root(entry).contains("'green', 'red', 'blue', 'pink', 'obsidian', 'violet', 'ice'"))
        }
        val css = root("ui/app/assets/app.css")
        assertTrue("霓虹层+暗黑强制深舞台", css.contains("GUSI_V1063_R8_NEON") &&
            css.contains(":root[data-skin=\"obsidian\"]"))
        assertFalse("金色 hex 残留清零", css.contains("#8A5A00") || css.contains("#C08D46"))
    }

    @Test
    fun waveformUnifiedMiniAndFullscreen() {
        val css = root("ui/app/assets/app.css")
        assertTrue("迷你+全屏共用波形 mask 与霓虹渐变辉光",
            css.contains("--wave-mask") && css.contains("#seek, #lf-seek") &&
                css.contains("linear-gradient(90deg, var(--wave-a), var(--wave-b))") &&
                css.contains("wave-breathe") && css.contains(".np-progress"))
        for (p in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml",
            "res/layout/view_mini_player.xml")) {
            assertTrue("$p 使用 WaveSeekBar", main(p).contains("com.gusi.music.local.ui.WaveSeekBar"))
        }
        val wave = main("java/com/gusi/music/local/ui/WaveSeekBar.kt")
        assertTrue("Android 波形柱+双色渐变+呼吸+动画缩放静止",
            wave.contains("LinearGradient") && wave.contains("ANIMATOR_DURATION_SCALE") &&
                wave.contains("drawRoundRect"))
    }

    @Test
    fun launcherIconsAndVersions() {
        for (d in listOf("mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi")) {
            for (f in listOf("ic_launcher_background.png", "ic_launcher_foreground.png",
                "ic_launcher.png", "ic_launcher_round.png")) {
                assertTrue("mipmap-$d/$f 存在", File("src/main/res/mipmap-$d/$f").exists())
            }
        }
        assertTrue("SW 缓存 gusi-v40", root("ui/app/sw.js").contains("gusi-v40"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 54") && gradle.contains("versionName = \"1.0.53\""))
    }
}
