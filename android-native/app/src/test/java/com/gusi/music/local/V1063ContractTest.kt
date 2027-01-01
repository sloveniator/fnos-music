package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.62 网页 / v1.0.52 Android 第七轮：底部7槽真对称 + 曲名左上角 + 设计管理库全面升级（深夜唱片店）。 */
class V1063ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun webSevenSlotMirrorAndTitleTopLeft() {
        val html = root("ui/app/index.html")
        val css = root("ui/app/assets/app.css")
        val order = listOf("lf-mode", "lf-lyric", "lf-prev", "lf-play", "lf-next", "lf-download", "lf-vol-ico")
        val idx = order.map { html.indexOf("id=\"$it\"") }
        assertTrue("7槽顺序 模式/歌词/上一首/播放/下一首/下载/音量，播放正中",
            idx.all { it >= 0 } && idx == idx.sorted())
        assertTrue("7等宽槽镜像网格", css.contains("GUSI_V1062_R7") &&
            css.contains("grid-template-columns: repeat(7, 1fr)"))
        assertTrue("音量浮层含静音+滑杆+百分比", html.contains("id=\"lf-vol-pop\"") &&
            html.contains("id=\"lf-mute\"") && html.contains("id=\"lf-vol-pct\""))
        val panel = html.substring(html.indexOf("class=\"lf-panel\""))
        assertTrue("面板只剩控件，曲名/歌手/专辑在左上角",
            !panel.contains("lf-track-row") && html.contains("id=\"lf-artist\"") &&
                html.contains("id=\"lf-album\""))
        assertTrue("深夜唱片店基调层：暖纸+衬线标题+沟槽分隔",
            css.contains("#F6F1E7") && css.contains("Noto Serif SC"))
        assertTrue("SW 缓存 gusi-v40", root("ui/app/sw.js").contains("gusi-v40"))
    }

    @Test
    fun androidSevenSlotMirrorAndTitleTopLeft() {
        for (p in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = main(p)
            val order = listOf("player_mode", "player_lyric_toggle", "player_prev", "player_play",
                "player_next", "player_download_song", "player_queue")
            val idx = order.map { xml.indexOf("@+id/$it") }
            assertTrue("$p 7槽顺序且等宽", idx.all { it >= 0 } && idx == idx.sorted() &&
                xml.split("android:layout_weight=\"1\"").size - 1 >= 7)
            assertTrue("$p 曲名三行+专辑，面板外", xml.contains("@+id/player_album"))
        }
        assertTrue("沟槽分隔线 drawable", main("res/drawable/bg_groove_divider.xml").isNotEmpty())
    }

    @Test
    fun versionsBumped() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 54") && gradle.contains("versionName = \"1.0.53\""))
    }
}
