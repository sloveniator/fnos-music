package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.86 网页 / v1.0.75 Android 第三十一轮：下载钮下对齐+logo+波形增高。 */
class V1086ContractTest {
    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)
    @Test fun r31() {
        val css = root("ui/app/assets/app.css")
        assertTrue("r31 标记", css.contains("GUSI_V1086_R31"))
        assertTrue("全屏波形48", css.contains("height:48px;-webkit-mask-size:216px 48px"))
        assertTrue("迷你波形28", css.contains("#player #seek{height:28px"))
        val html = root("ui/app/index.html")
        assertTrue("下载卡在账号区上方(r32纠正)", html.indexOf("side-app-dl") < html.indexOf("side-foot"))
        assertTrue("Android全屏波形44dp", main("res/layout/activity_player.xml").contains("android:layout_height=\"44dp\""))
    }
    @Test fun versions() {
        assertTrue(root("ui/app/sw.js").contains("gusi-v64"))
        assertTrue(root("ui/app/assets/app.js").contains("网页 v1.0.87"))
        val g = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(g.contains("versionCode = 76") && g.contains("versionName = \"1.0.75\""))
    }
}
