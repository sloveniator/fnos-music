package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.75 网页 / v1.0.65 Android 第二十轮紧急修复：迷你波形进度与触控 UI
 * 零重叠——两行结构（上行波形专属带+下行三段式控件，留白≥6px）。
 */
class V1076ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun miniWaveTwoRowsNoOverlap() {
        val css = root("ui/app/assets/app.css")
        assertTrue("r20 两行结构", css.contains("GUSI_V1076_R20") &&
            css.contains("#player{height:98px;padding:30px 20px 10px}") &&
            css.contains("#player .seek-row{top:6px;left:20px;right:20px"))
        assertTrue("波形带独立背景分隔", css.contains("border:1px solid var(--line-soft);border-radius:10px"))
        assertTrue("拖动放大只在带内", css.contains("#player.seeking #seek .seek-knob{height:20px}"))
        assertTrue("手机同两行废弃贴顶线", css.contains("#player .np-progress,#player .np-seek{display:none}"))
        val mini = main("res/layout/view_mini_player.xml")
        assertTrue("Android 波形带在控件行上方", mini.indexOf("mini_progress") in 0 until mini.indexOf("mini_cover"))
        assertTrue("Android 波形带留白分隔", mini.contains("layout_marginBottom=\"6dp\"") &&
            mini.contains("android:background=\"@color/line\""))
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v52", root("ui/app/sw.js").contains("gusi-v52"))
        assertTrue("网页 v1.0.75", root("ui/app/assets/app.js").contains("网页 v1.0.75"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 66") && gradle.contains("versionName = \"1.0.65\""))
    }
}
