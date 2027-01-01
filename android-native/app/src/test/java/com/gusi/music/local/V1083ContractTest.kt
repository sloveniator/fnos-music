package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.82 网页 / v1.0.72 Android 第二十七轮：删左上返回钮+触控居中修复。
 * 退出走系统/浏览器返回与 Esc；竖屏核心组真居中，···右缘避让不牺牲居中。
 */
class V1083ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun noBackButtonExitPaths() {
        val html = root("ui/app/index.html")
        assertTrue("全屏无返回钮", !html.contains("lf-close"))
        val js = root("ui/app/assets/app.js")
        assertTrue("history 标记", js.contains("gusiLf"))
        assertTrue("popstate 关全屏", js.contains("popstate"))
        assertTrue("Esc 走 togglePlayPage", js.contains("togglePlayPage(false)"))
        val portrait = main("res/layout/activity_player.xml")
        val land = main("res/layout-land/activity_player.xml")
        assertTrue("Android 竖屏无返回钮", !portrait.contains("player_back"))
        assertTrue("Android 横屏无返回钮", !land.contains("player_back"))
        val kt = main("java/com/gusi/music/local/ui/PlayerActivity.kt")
        assertTrue("无 playerBack 绑定", !kt.contains("playerBack"))
    }

    @Test
    fun centeringFixed() {
        val css = root("ui/app/assets/app.css")
        assertTrue("r27 标记", css.contains("GUSI_V1083_R27"))
        assertTrue("竖屏核心组真居中列宽", css.contains(
            "grid-template-columns:59px 60px 60px 60px 59px"))
        assertTrue("320 档列宽", css.contains(
            "grid-template-columns:48px 49px 50px 49px 48px"))
        val portrait = main("res/layout/activity_player.xml")
        assertTrue("Android 竖屏去右 padding 偏歪", !portrait.contains(
            "paddingEnd=\"40dp\""))
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v60", root("ui/app/sw.js").contains("gusi-v60"))
        assertTrue("网页 v1.0.83", root("ui/app/assets/app.js").contains("网页 v1.0.83"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 74") && gradle.contains("versionName = \"1.0.73\""))
    }
}
