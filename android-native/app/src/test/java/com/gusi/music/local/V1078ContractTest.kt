package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.77 网页 / v1.0.67 Android 第二十二轮：···折叠原则 + 车机再收一档。
 * 推翻第十轮底部五钮全展开：次要功能全进···菜单，外露只留主行动+音量，留白优先。
 */
class V1078ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun foldIntoMoreMenu() {
        val html = root("ui/app/index.html")
        assertTrue("全屏有···", html.contains("id=\"lf-more\""))
        for (gone in listOf("lf-queue", "lf-add", "lf-download", "lf-share", "np-add")) {
            assertTrue("外露钮已折叠 $gone", !html.contains("id=\"$gone\""))
        }
        val js = root("ui/app/assets/app.js")
        assertTrue("菜单 full 模式含队列", js.contains("if (full) item('queue', '播放队列'"))
        assertTrue("菜单含加入歌单", js.contains("item('add', '加入歌单'"))
        assertTrue("lf-more 绑定", js.contains("openNpMore(lfMore, true)"))
        val css = root("ui/app/assets/app.css")
        assertTrue("r22 标记", css.contains("GUSI_V1078_R22"))
        assertTrue("菜单限高内滚", css.contains("max-height:calc(100dvh - 20px)"))
    }

    @Test
    fun carOneStepSmaller() {
        val css = root("ui/app/assets/app.css").substringAfter("GUSI_V1078_R22")
        assertTrue("车机播放56", css.contains(".lf-orb.play{width:56px;height:56px}"))
        assertTrue("车机传输44", css.contains(".lf-orb{width:44px;height:44px}"))
        assertTrue("车机双钮44", css.contains(".lf-pref{width:44px;height:44px;min-width:44px;min-height:44px}"))
        assertTrue("车机曲名20", css.contains("#lf-title{font-size:20px}"))
        for (d in listOf("values-h480dp-land", "values-sw600dp-h480dp-land", "values-w600dp-h480dp-land")) {
            val dim = main("res/$d/dimens.xml")
            assertTrue("$d slot44", dim.contains("<dimen name=\"player_slot_btn\">44dp</dimen>"))
            assertTrue("$d big56", dim.contains("<dimen name=\"player_slot_btn_big\">56dp</dimen>"))
            assertTrue("$d pref44", dim.contains("<dimen name=\"player_pref_btn\">44dp</dimen>"))
            assertTrue("$d bottom44", dim.contains("<dimen name=\"player_bottom_btn\">44dp</dimen>"))
        }
    }

    @Test
    fun androidFold() {
        for (layout in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = main(layout)
            assertTrue("$layout 有 player_more", xml.contains("@+id/player_more"))
            for (gone in listOf("player_queue", "player_add", "player_download_song", "player_share", "player_download\"")) {
                assertTrue("$layout 已折叠 $gone", !xml.contains("@+id/$gone"))
            }
        }
        assertTrue("迷你队列已折叠", !main("res/layout/view_mini_player.xml").contains("mini_queue"))
        val player = main("java/com/gusi/music/local/ui/PlayerActivity.kt")
        assertTrue("playerMore 菜单", player.contains("showPlayerMore()") && player.contains("\"下载管理\""))
        val mainKt = main("java/com/gusi/music/local/ui/MainActivity.kt")
        assertTrue("迷你菜单含队列", mainKt.contains("arrayOf(\"播放队列\""))
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v54", root("ui/app/sw.js").contains("gusi-v54"))
        assertTrue("网页 v1.0.77", root("ui/app/assets/app.js").contains("网页 v1.0.77"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 68") && gradle.contains("versionName = \"1.0.67\""))
    }
}
