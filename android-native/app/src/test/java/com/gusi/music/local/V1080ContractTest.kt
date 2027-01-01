package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.79 网页 / v1.0.69 Android 第二十四轮：模式图标重设计+全屏控件合并单行。
 * 核心五槽 [模式][上一首][播放][下一首][音量] 对称，···额外钮挂音量右侧，删除原底部行；
 * 模式四态图标双色点缀与波形同源。
 */
class V1080ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun webCoreFiveSlots() {
        val html = root("ui/app/index.html")
        val order = listOf("lf-mode", "lf-prev", "lf-play", "lf-next", "lf-vol-ico", "lf-more")
        val idx = order.map { html.indexOf("id=\"$it\"") }
        assertTrue("核心五槽+···齐全", idx.all { it >= 0 })
        assertTrue("顺序模式首音量右···", idx == idx.sorted())
        assertTrue("底部行已删", !html.contains("lf-bottom-row"))
        assertTrue("占位已删", !html.contains("lf-orb-spacer"))
        val css = root("ui/app/assets/app.css")
        assertTrue("r24 标记", css.contains("GUSI_V1080_R24") && css.contains("lf-core"))
        val js = root("ui/app/assets/app.js")
        assertTrue("队列折叠菜单", js.contains("item('queue', '播放队列'") && !html.contains("id=\"lf-queue\""))
        assertTrue("模式图标双色", js.contains("ic-duo-s") && js.contains("SVG_SHUFFLE"))
    }

    @Test
    fun androidCoreFiveSlots() {
        for (layout in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = main(layout)
            val order = listOf("player_mode", "player_prev", "player_play",
                "player_next", "player_volume", "player_more")
            val idx = order.map { xml.indexOf("@+id/$it") }
            assertTrue("$layout 核心五槽+···齐全", idx.all { it >= 0 })
            assertTrue("$layout 顺序", idx == idx.sorted())
            assertTrue("$layout 底部行已删", !xml.contains("player_bottom_row"))
        }
        val kt = main("java/com/gusi/music/local/ui/PlayerActivity.kt")
        assertTrue("队列折叠菜单", kt.contains("\"播放队列\", \"加入歌单\"") && !kt.contains("playerQueue"))
        for (d in listOf("ic_mode_loop_all", "ic_mode_shuffle", "ic_mode_loop_one",
                "ic_mode_sequential")) {
            assertTrue("图标 $d", File("src/main/res/drawable/$d.xml").exists())
        }
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v60", root("ui/app/sw.js").contains("gusi-v60"))
        assertTrue("网页 v1.0.83", root("ui/app/assets/app.js").contains("网页 v1.0.83"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 74") && gradle.contains("versionName = \"1.0.73\""))
    }
}
