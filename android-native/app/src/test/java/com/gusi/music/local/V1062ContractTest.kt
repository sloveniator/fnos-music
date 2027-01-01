package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.61 网页 / v1.0.51 Android：喜欢左/不喜欢右 + 底部按钮间距拉开。 */
class V1062ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun webLoveLeftDislikeRightAndGaps() {
        val html = root("ui/app/index.html")
        val css = root("ui/app/assets/app.css")
        assertTrue("全屏双圆钮喜欢左、不喜欢右",
            html.indexOf("id=\"lf-love\"") < html.indexOf("id=\"lf-dislike\""))
        assertTrue("第六轮 CSS 层：左组 gap 24、三键 20、音量组 12，窄屏 16/16",
            css.contains("GUSI_V1061_PLAYER_R6_BEGIN") &&
                css.contains(".lyric-full .lf-panel .lf-side { gap: 24px; }") &&
                css.contains(".lyric-full .lf-panel .lf-transport { gap: 20px; }") &&
                css.contains(".lyric-full .lf-panel .vol-wrap { gap: 12px; }") &&
                css.contains(".lyric-full .lf-panel .lf-side { gap: 16px; }") &&
                css.contains(".lyric-full .lf-panel .lf-transport { gap: 16px; }"))
        assertTrue("SW 缓存 gusi-v38", root("ui/app/sw.js").contains("gusi-v38"))
    }

    @Test
    fun androidLoveLeftDislikeRightAndGaps() {
        val port = main("res/layout/activity_player.xml")
        val land = main("res/layout-land/activity_player.xml")
        for ((name, xml) in listOf("竖屏" to port, "横屏" to land)) {
            assertTrue("$name 双圆钮喜欢左、不喜欢右",
                xml.indexOf("player_fav") < xml.indexOf("player_dislike"))
            assertTrue("$name 传输行五槽水平边距 + 顶栏队列间隔",
                xml.split("android:layout_marginStart=\"@dimen/space_050\"").size - 1 >= 5 &&
                    xml.contains("android:id=\"@+id/player_queue\" android:layout_marginStart=\"@dimen/space_100\""))
        }
        val mini = main("res/layout/view_mini_player.xml")
        assertTrue("迷你播放三钮间隔",
            mini.split("android:layout_marginStart=\"@dimen/space_050\"").size - 1 >= 3)
    }

    @Test
    fun versionsBumped() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 52") && gradle.contains("versionName = \"1.0.51\""))
    }
}
