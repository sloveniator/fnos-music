package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.64 网页 / v1.0.54 Android 第九轮：openspot 功能吸收 + 无边界全屏 + 按钮框架重构。 */
class V1065ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun borderlessFullscreenOpenspotFramework() {
        val html = root("ui/app/index.html")
        assertTrue("无边界容器+五钮控制行+底部图标标签行",
            html.contains("lf-borderless") && html.contains("lf-shuffle") &&
                html.contains("lf-repeat") && html.contains("lf-bottom-row") &&
                html.contains("lf-add") && html.contains("lf-share") && html.contains("lf-queue"))
        assertFalse("旧面板方框已移除", html.contains("lf-panel"))
        val css = root("ui/app/assets/app.css")
        assertTrue("无框样式+底部暗角+主题三模式", css.contains("GUSI_V1064_R9") &&
            css.contains("data-theme=\"dark\"") && css.contains("data-theme=\"light\""))
        for (p in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = main(p)
            assertTrue("$p 无框+随机/循环拆分+底部行",
                xml.contains("player_shuffle") && xml.contains("player_bottom_row") &&
                    xml.contains("player_add") && xml.contains("player_share"))
            assertFalse("$p 面板背景已移除", xml.contains("bg_player_panel"))
        }
    }

    @Test
    fun openspotSettingsAndFeatures() {
        val js = root("ui/app/assets/app.js")
        for (key in listOf("gusi_theme_mode", "gusi_language", "gusi_provider",
            "gusi_rotating_cover", "gusi_trending", "gusi_region", "gusi_first_run_done",
            "gusi_saved_media", "offline-banner", "import-spotify", "queue-clear")) {
            assertTrue("网页含 $key", js.contains(key) || root("ui/app/index.html").contains(key))
        }
        val api = root("server/src/web/api.ts")
        assertTrue("Spotify 导入+在线快照入歌单接口",
            api.contains("import-spotify") && api.contains("addOnlineTracks"))
        assertTrue("Spotify 独立实现无硬编码 Cookie",
            root("server/src/online/spotify-import.ts").contains("embed/playlist") &&
                !root("server/src/online/spotify-import.ts").contains("Cookie"))
        val settings = main("java/com/gusi/music/local/ui/SettingsFragment.kt")
        assertTrue("Android 主题/旋转/趋势/分享设置",
            settings.contains("theme_mode") && settings.contains("rotating_cover") &&
                settings.contains("trending_enabled") && settings.contains("分享应用"))
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v41", root("ui/app/sw.js").contains("gusi-v41"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 55") && gradle.contains("versionName = \"1.0.54\""))
    }
}
