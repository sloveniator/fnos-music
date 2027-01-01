package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.81 网页 / v1.0.71 Android 第二十六轮：按钮间距分形态校准+波形总时长。
 * 网页端太松散收紧成组、移动端太拥挤放宽；波形左右常显当前/总时长，
 * 迷你波形带右侧常显总时长，拖动气泡保留。
 */
class V1082ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun webSpacingAndTimes() {
        val css = root("ui/app/assets/app.css")
        assertTrue("r26 标记", css.contains("GUSI_V1082_R26"))
        assertTrue("桌面五槽固定列宽收紧", css.contains(
            "grid-template-columns:74px 74px 84px 74px 74px"))
        assertTrue("竖屏槽距放宽", css.contains(
            "grid-template-columns:54px 52px 54px 52px 54px"))
        assertTrue("波形左右时长常显", css.contains(".lyric-full .lf-time{"))
        assertTrue("迷你总时长常显", css.contains("#player #t-dur{display:block"))
        val html = root("ui/app/index.html")
        assertTrue("左当前右总时长", html.indexOf("lf-t-cur") < html.indexOf("lf-seek\"")
            && html.indexOf("lf-seek\"") < html.indexOf("lf-t-dur"))
        assertTrue("拖动气泡保留", html.contains("lf-b-cur") && html.contains("lf-b-dur"))
        assertTrue("气泡类挂 lf-ctrls", root("ui/app/assets/app.js")
            .contains("closest('.lf-ctrls')"))
    }

    @Test
    fun androidSpacingAndTimes() {
        val portrait = main("res/layout/activity_player.xml")
        assertTrue("竖屏槽距（r27 居中收窄）", portrait.contains(
            "layout_marginStart=\"1dp\" android:layout_marginEnd=\"1dp\""))
        assertTrue("竖屏时长常显", !portrait.contains("alpha=\"0\""))
        assertTrue("波形避让读数", portrait.contains("paddingStart=\"46dp\""))
        val land = main("res/layout-land/activity_player.xml")
        assertTrue("横屏槽距收紧 4dp", land.contains(
            "layout_marginStart=\"2dp\" android:layout_marginEnd=\"2dp\""))
        assertTrue("横屏时长常显", !land.contains("alpha=\"0\""))
        val mini = main("res/layout/view_mini_player.xml")
        assertTrue("迷你总时长", mini.contains("@+id/mini_dur"))
        assertTrue("迷你总时长赋值", main(
            "java/com/gusi/music/local/ui/MainActivity.kt").contains("miniDur.text"))
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v59", root("ui/app/sw.js").contains("gusi-v59"))
        assertTrue("网页 v1.0.82", root("ui/app/assets/app.js").contains("网页 v1.0.82"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 73") && gradle.contains("versionName = \"1.0.72\""))
    }
}
