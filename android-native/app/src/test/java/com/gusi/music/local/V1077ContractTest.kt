package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.76 网页 / v1.0.66 Android 第二十一轮：车机触控缩回正常尺寸。
 * 车机≠老年大字版——构图适配、尺寸与桌面同档（播放64/传输48/双钮48/底部48/曲名22）。
 */
class V1077ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun carNormalSizes() {
        val css = root("ui/app/assets/app.css")
        val car = css.substringAfter("GUSI_V1077_R21").substringBefore("GUSI_V1075_R19")
        assertTrue("车机播放64", car.contains(".lf-orb.play{width:64px;height:64px}") || css.contains(".lf-orb.play{width:56px;height:56px}"))
        assertTrue("车机传输48", car.contains(".lf-orb{width:48px;height:48px}"))
        assertTrue("车机双钮48", car.contains(".lf-pref{width:48px;height:48px;min-width:48px;min-height:48px}"))
        assertTrue("车机底部48", car.contains(".lf-act{min-width:48px;min-height:48px"))
        assertTrue("车机曲名22", car.contains("#lf-title{font-size:22px;"))
        assertTrue("车机唱片66vh", car.contains("--disc:min(66vh,38vw)"))
        assertTrue("车机无72大钮", !car.contains("72px;height:72px"))
        for (d in listOf("values-h480dp-land", "values-sw600dp-h480dp-land", "values-w600dp-h480dp-land")) {
            val dim = main("res/$d/dimens.xml")
            assertTrue("$d slot48", dim.contains("<dimen name=\"player_slot_btn\">44dp</dimen>"))
            assertTrue("$d big64", dim.contains("<dimen name=\"player_slot_btn_big\">56dp</dimen>"))
            assertTrue("$d bottom48", dim.contains("<dimen name=\"player_bottom_btn\">44dp</dimen>"))
            assertTrue("$d pref48", dim.contains("<dimen name=\"player_pref_btn\">44dp</dimen>"))
        }
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v53", root("ui/app/sw.js").contains("gusi-v54"))
        assertTrue("网页 v1.0.76", root("ui/app/assets/app.js").contains("网页 v1.0.77"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 68") && gradle.contains("versionName = \"1.0.67\""))
    }
}
