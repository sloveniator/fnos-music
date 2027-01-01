package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.80 网页 / v1.0.70 Android 第二十五轮：···去圆圈靠最右留白。
 * 抽屉三点单独成钮与圆按钮区分，不参与对称，贴最右边角留空白；
 * 核心五槽 [模式][上一首][播放][下一首][音量] 对称不变。
 */
class V1081ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun webMoreNoCircle() {
        val html = root("ui/app/index.html")
        assertTrue("lf-more 去 lf-orb 圆钮类", html.contains("id=\"lf-more\" class=\"icon-btn lf-more\""))
        val css = root("ui/app/assets/app.css")
        assertTrue("r25 标记", css.contains("GUSI_V1081_R25"))
        assertTrue("lf-more 绝对定位贴右", css.contains(".lyric-full #lf-more{position:fixed;right:20px"))
        assertTrue("lf-more 无圆背景", css.contains("background:none;border:none;border-radius:0"))
        assertTrue("核心五槽网格五列", css.contains(
            ".lf-transport.lf-core{grid-template-columns:repeat(2,1fr) auto repeat(2,1fr)}"))
        assertTrue("迷你···去圆", css.contains("#player #np-more{background:none"))
    }

    @Test
    fun androidMoreNoCircle() {
        for (layout in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = main(layout)
            val more = xml.substringAfter("@+id/player_more").substringBefore("/>")
            assertTrue("$layout ···无圆背景", more.contains("@android:color/transparent")
                && !more.contains("bg_slot_circle"))
            assertTrue("$layout ···右端叠加", xml.contains("end|center_vertical"))
            val order = listOf("player_mode", "player_prev", "player_play",
                "player_next", "player_volume", "player_more")
            val idx = order.map { xml.indexOf("@+id/$it") }
            assertTrue("$layout 顺序不变", idx.all { it >= 0 } && idx == idx.sorted())
        }
        val mini = main("res/layout/view_mini_player.xml")
        val mm = mini.substringAfter("@+id/mini_more").substringBefore("/>")
        assertTrue("迷你···无圆背景+右留白", mm.contains("@android:color/transparent")
            && mm.contains("layout_marginEnd=\"12dp\""))
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v59", root("ui/app/sw.js").contains("gusi-v59"))
        assertTrue("网页 v1.0.82", root("ui/app/assets/app.js").contains("网页 v1.0.82"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 73") && gradle.contains("versionName = \"1.0.72\""))
    }
}
