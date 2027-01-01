package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.74 网页 / v1.0.65 Android 第十九轮：迷你栏三段式（框架参考网易云，
 * 图标/波形自有）+ 更多菜单真功能 + 音质徽标真实数据。
 */
class V1075ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun miniThreeSegments() {
        val html = root("ui/app/index.html")
        val footer = html.substring(html.indexOf("id=\"player\""), html.indexOf("</footer>"))
        val order = listOf("np-cover", "np-name", "np-love", "btn-mode", "btn-prev", "btn-play",
            "btn-next", "btn-queue", "np-quality", "np-add", "vol-ico", "np-more")
            .map { footer.indexOf("id=\"$it\"") }
        assertTrue("左信息/中传输/右工具顺序", order.all { it >= 0 } && order == order.sorted())
        assertTrue("迷你下载/分享收进更多菜单", !footer.contains("np-download") && !footer.contains("np-share"))
        val css = root("ui/app/assets/app.css")
        assertTrue("顶边波形+播放渐变辉光", css.contains("GUSI_V1075_R19") &&
            css.contains("#player .seek-row{position:absolute") &&
            css.contains("linear-gradient(135deg,var(--accent),var(--accent2))"))
        assertTrue("手机三段压缩触控44", css.contains("#player .ctrls .icon-btn{width:44px;height:44px}"))
    }

    @Test
    fun moreMenuRealFunctions() {
        val js = root("ui/app/assets/app.js")
        assertTrue("菜单真功能", js.contains("openNpMore") && js.contains("云端下载（到 NAS 曲库）") &&
            js.contains("下载到本地（本机设备）") && js.contains("toggleSfxPanel(true)") &&
            js.contains("减少推荐") && js.contains("toggleDislikeOf"))
        assertTrue("无一起听假项", !js.contains("一起听"))
        assertTrue("音质徽标真实数据", js.contains("paintQualityBadge") && js.contains("绝不造假徽标"))
        val ma = main("java/com/gusi/music/local/ui/MainActivity.kt")
        assertTrue("Android 更多菜单", ma.contains("showMiniMore") && ma.contains("AudioFxActivity") &&
            ma.contains("PREF_DISLIKE"))
        assertTrue("Android 迷你更多钮", main("res/layout/view_mini_player.xml").contains("mini_more"))
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v52", root("ui/app/sw.js").contains("gusi-v54"))
        assertTrue("网页 v1.0.76", root("ui/app/assets/app.js").contains("网页 v1.0.77"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 68") && gradle.contains("versionName = \"1.0.67\""))
    }
}
