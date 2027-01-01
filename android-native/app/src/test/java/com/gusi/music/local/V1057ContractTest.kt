package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.56 网页 / v1.0.50 Android：全屏播放控件合并为统一经典控制面板（两端同一语言）。 */
class V1057ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun webSinglePanelClassicThreeRows() {
        val html = root("ui/app/index.html")
        val css = root("ui/app/assets/app.css")
        assertTrue("网页单一面板容器，不再两件分离", html.contains("class=\"lf-panel\"") &&
            !html.contains("class=\"lf-card\""))
        val panel = html.substring(html.indexOf("class=\"lf-panel\""), html.indexOf("id=\"lf-vol\""))
        assertTrue("面板只剩控件：波形进度→传输行，曲名在左上角（第七轮）",
            !panel.contains("lf-track-row") && html.contains("id=\"lf-artist\"") &&
                panel.indexOf("id=\"lf-seek\"") < panel.indexOf("lf-btns") &&
                panel.indexOf("id=\"lf-mode\"") < panel.indexOf("id=\"lf-prev\"") &&
                panel.indexOf("id=\"lf-play\"") < panel.indexOf("id=\"lf-vol-ico\""))
        assertTrue("全部既有 id 保留（JS 绑定不变）",
            listOf("lf-seek", "lf-seek-fill", "lf-t-cur", "lf-t-dur", "lf-title", "lf-artist", "lf-album",
                "lf-mode", "lf-prev", "lf-play", "lf-next", "lf-love", "lf-lyric", "lf-vol", "lf-vol-ico")
                .all { html.contains("id=\"$it\"") })
        assertTrue("面板限宽居中、深色玻璃两种系统模式一致（修浅色发白）",
            css.contains("GUSI_V1056_PLAYER_PANEL_BEGIN") &&
                css.contains("width: min(820px, 100%)") &&
                css.contains("rgba(30, 38, 58, .78)") && css.contains("color: #F5F8FF"))
        assertTrue("传输行左模式/中三键/右音效音量，播放键视觉中心",
            css.contains("grid-template-columns: 1fr auto 1fr") &&
                css.contains(".lf-transport") && css.contains(".lf-side-left") && css.contains(".lf-side-right"))
        assertTrue("面板三段 stagger 入场与减少动效静止",
            css.contains("@keyframes lf-panel-in") && css.contains("animation-delay: 45ms") &&
                css.contains("animation-delay: 83ms"))
        assertTrue("Service Worker 缓存递增至 gusi-v39", root("ui/app/sw.js").contains("gusi-v39"))
    }

    @Test
    fun androidSinglePanelBothOrientations() {
        for (p in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = main(p)
            assertTrue("$p 单一面板容器", xml.contains("android:id=\"@+id/player_panel\"") &&
                xml.contains("@drawable/bg_player_panel"))
            val panel = xml.substring(xml.indexOf("player_panel"))
            assertTrue("$p 面板只剩控件：进度行→传输行，曲名在面板外左上角（第七轮）",
                !panel.contains("player_title") &&
                    panel.indexOf("player_seek_row") < panel.indexOf("player_transport_row"))
            assertTrue("$p 全部既有 id 保留",
                listOf("player_title", "player_sub", "player_fav", "player_dislike", "player_cur",
                    "player_seek", "player_dur", "player_mode", "player_prev", "player_play",
                    "player_next", "player_download_song", "player_lyrics", "player_disc",
                    "player_lyric_toggle", "player_download", "player_queue").all { xml.contains("@+id/$it") })
            assertTrue("$p 曲名左上角左对齐", xml.contains("android:gravity=\"start\""))
        }
        val drawable = main("res/drawable/bg_player_panel.xml")
        assertTrue("面板 drawable 用令牌表面+描边+大圆角",
            drawable.contains("@color/card") && drawable.contains("@color/line") &&
                drawable.contains("@dimen/radius_2xl"))
        val act = main("java/com/gusi/music/local/ui/PlayerActivity.kt")
        assertTrue("面板控件全 pressable + 三段 stagger + 拖动放大",
            act.contains("Motion.pressable(it)") &&
                act.contains("b.playerTrackRow, b.playerSeekRow, b.playerTransportRow") &&
                act.contains("scaleY(1.3f)"))
    }

    @Test
    fun versionsBumped() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 53") && gradle.contains("versionName = \"1.0.50\""))
        assertFalse("网页不再残留 lf-card 结构", root("ui/app/index.html").contains("lf-card"))
    }
}
