package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.83 网页 / v1.0.73 Android 第二十八轮：按钮间距舒适档。
 * 太紧凑->舒适中间档：桌面槽距 40/32、车机 26/22、竖屏 15.5/12
 * （居中+···贴右双约束下圆钮保 44 的几何上限附近），真居中镜像不变。
 */
class V1084ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun comfortSpacing() {
        val css = root("ui/app/assets/app.css")
        assertTrue("r28 标记", css.contains("GUSI_V1084_R28"))
        assertTrue("桌面舒适列宽", css.contains(
            "grid-template-columns:88px 88px 92px 88px 88px"))
        assertTrue("车机舒适列宽", css.contains(
            "grid-template-columns:70px 70px 74px 70px 70px"))
        assertTrue("竖屏舒适列宽", css.contains(
            "grid-template-columns:59px 60px 60px 60px 59px"))
        val portrait = main("res/layout/activity_player.xml")
        assertTrue("Android 竖屏槽距 margin 7dp", portrait.contains(
            "android:layout_marginStart=\"7dp\" android:layout_marginEnd=\"7dp\""))
        val land = main("res/layout-land/activity_player.xml")
        assertTrue("Android 横屏槽距 margin 8dp", land.contains(
            "android:layout_marginStart=\"8dp\" android:layout_marginEnd=\"8dp\""))
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v60", root("ui/app/sw.js").contains("gusi-v60"))
        assertTrue("网页 v1.0.83", root("ui/app/assets/app.js").contains("网页 v1.0.83"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 74") && gradle.contains("versionName = \"1.0.73\""))
    }
}
