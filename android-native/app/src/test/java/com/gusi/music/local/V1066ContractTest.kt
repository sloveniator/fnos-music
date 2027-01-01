package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.65 网页 / v1.0.55 Android 第十轮：底部控件主流惯例重排 + 歌词改点封面交互。 */
class V1066ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun bottomRowMainstreamOrderNoLyricButton() {
        val html = root("ui/app/index.html")
        // 音量最左，下载/分享最右两个，队列/加入歌单居中
        val order = listOf("lf-vol-ico", "lf-queue", "lf-add", "lf-download", "lf-share")
        val idx = order.map { html.indexOf("id=\"$it\"") }
        assertTrue("网页底部行顺序 $order", idx.all { it >= 0 } && idx == idx.sorted())
        assertFalse("网页歌词钮已删除", html.contains("id=\"lf-lyric\"") || html.contains("id=\"btn-lyric\""))
        // 迷你栏：音量左簇首位，下载/分享最右两个；传输行随机/上/播放/下/循环/队列
        val mini = listOf("vol-ico", "np-download", "np-share").map { html.indexOf("id=\"$it\"") }
        assertTrue("迷你右簇顺序", mini.all { it >= 0 } && mini == mini.sorted())
        val ctrls = listOf("btn-shuffle", "btn-prev", "btn-play", "btn-next", "btn-mode", "btn-queue")
            .map { html.indexOf("id=\"$it\"") }
        assertTrue("迷你传输行主流序", ctrls.all { it >= 0 } && ctrls == ctrls.sorted())
        for (p in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = main(p)
            val aOrder = listOf("player_volume", "player_queue", "player_add",
                "player_download_song", "player_share").map { xml.indexOf("@+id/$it") }
            assertTrue("$p 底部行顺序", aOrder.all { it >= 0 } && aOrder == aOrder.sorted())
            assertFalse("$p 歌词钮已删除", xml.contains("player_lyric_toggle"))
        }
        val miniXml = main("res/layout/view_mini_player.xml")
        val mOrder = listOf("mini_fav", "mini_play", "mini_next", "mini_queue")
            .map { miniXml.indexOf("@+id/$it") }
        assertTrue("Android 迷你顺序 喜欢/播放/下一首/队列",
            mOrder.all { it >= 0 } && mOrder == mOrder.sorted())
    }

    @Test
    fun coverTapTogglesLyrics() {
        val js = root("ui/app/assets/app.js")
        assertTrue("网页点封面切换+单击判定+一次性提示+L 键",
            js.contains("toggleLfLyrics") && js.contains("lf-disc-wrap") &&
                js.contains("gusi_cover_hint_done") && js.contains("点封面看歌词") &&
                js.contains("case 'KeyL'"))
        val html = root("ui/app/index.html")
        assertTrue("唱片无障碍开关+提示元素",
            html.contains("lf-cover-hint") && html.contains("aria-pressed") &&
                html.contains("点封面切换歌词"))
        val css = root("ui/app/assets/app.css")
        assertTrue("按压反馈+提示样式+音量浮层左对齐", css.contains("GUSI_V1065_R10") &&
            css.contains("lf-press") && css.contains("lf-cover-hint"))
        val kt = main("java/com/gusi/music/local/ui/PlayerActivity.kt")
        assertTrue("Android 点封面+歌词区返回+系统音量面板+一次性提示",
            kt.contains("playerCoverWrap.setOnClickListener") &&
                kt.contains("onSingleTapConfirmed") &&
                kt.contains("AudioManager.FLAG_SHOW_UI") &&
                kt.contains("cover_hint_done"))
        assertFalse("Android 歌词钮绑定已删除", kt.contains("playerLyricToggle"))
    }

    @Test
    fun versions() {
        // 版本号由最新契约 V1067 断言（第十一轮升版后本项不再钉旧版本）
        assertTrue("SW 缓存存在", root("ui/app/sw.js").contains("const CACHE = 'gusi-v"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode =") && gradle.contains("versionName ="))
    }
}
