package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.78 网页 / v1.0.68 Android 第二十三轮：随机/循环两钮合并为单模式钮四态循环。
 * 推翻第九轮照搬 openspot 拆分（用户定版）：一个钮点击循环
 * 列表循环→随机播放→单曲循环→顺序播放（播完停），图标随态变，单状态源。
 */
class V1079ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun webSingleModeButton() {
        val html = root("ui/app/index.html")
        assertTrue("全屏单模式钮", html.contains("id=\"lf-mode\""))
        assertTrue("迷你单模式钮", html.contains("id=\"btn-mode\""))
        assertTrue("队列模式钮", html.contains("id=\"queue-mode\""))
        assertTrue("无占位无队列外露", !html.contains("lf-orb-spacer") && !html.contains("id=\"lf-queue\""))
        for (gone in listOf("lf-shuffle", "lf-repeat", "btn-shuffle", "queue-shuffle")) {
            assertTrue("双钮已删 $gone", !html.contains(gone))
        }
        val js = root("ui/app/assets/app.js")
        assertTrue("四态顺序", js.contains("const PLAY_MODES = ['all', 'shuffle', 'one', 'off']"))
        assertTrue("单状态源存储", js.contains("gusi_play_mode"))
        assertTrue("点击循环+toast", js.contains("cycleMode()") && js.contains("toast(PLAY_MODE_LABEL[m])"))
        assertTrue("旧存储迁移", js.contains("gusi_shuffle") && js.contains("gusi_repeat"))
        for (gone in listOf("lf-shuffle", "lf-repeat", "queue-shuffle", "btn-shuffle")) {
            assertTrue("JS 双钮引用已删 $gone", !js.contains(gone))
        }
        assertTrue("r23 标记", root("ui/app/assets/app.css").contains("GUSI_V1079_R23"))
    }

    @Test
    fun androidSingleModeButton() {
        for (layout in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = main(layout)
            assertTrue("$layout 单模式钮", xml.contains("@+id/player_mode"))
            assertTrue("$layout 随机钮已删", !xml.contains("player_shuffle"))
        }
        val track = main("java/com/gusi/music/local/model/Track.kt")
        assertTrue("四态循环顺序", track.contains("LOOP_ALL -> SHUFFLE") && track.contains("SHUFFLE -> LOOP_ONE")
            && track.contains("LOOP_ONE -> SEQUENTIAL") && track.contains("SEQUENTIAL -> LOOP_ALL"))
        val player = main("java/com/gusi/music/local/ui/PlayerActivity.kt")
        assertTrue("单钮点击循环", player.contains("snapshot().mode.next()"))
        assertTrue("四态图标", player.contains("ic_mode_shuffle") && player.contains("ic_mode_sequential")
            && player.contains("ic_mode_loop_one") && player.contains("ic_mode_loop_all"))
        assertTrue("队列模式钮", player.contains("R.id.queue_mode") && !player.contains("queue_shuffle"))
        assertTrue("迷你菜单模式项", main("java/com/gusi/music/local/ui/MainActivity.kt").contains("播放模式："))
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v58", root("ui/app/sw.js").contains("gusi-v58"))
        assertTrue("网页 v1.0.81", root("ui/app/assets/app.js").contains("网页 v1.0.81"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 72") && gradle.contains("versionName = \"1.0.71\""))
    }
}
