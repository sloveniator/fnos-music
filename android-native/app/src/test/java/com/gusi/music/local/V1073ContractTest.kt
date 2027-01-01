package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.72 网页 / v1.0.62 Android 第十七轮：设计管理库 v7 四步全站审查——
 * 唱片舞台构图（缩小+组合真居中+双钮对齐轴心）、后台入口控制台行、
 * 触控≥44/圆角阶梯/emoji 与纯黑白清零。
 */
class V1073ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun discStageCenteredSmaller() {
        val css = root("ui/app/assets/app.css")
        assertTrue("唱片舞台单一尺寸源", css.contains("GUSI_V1072_R17") &&
            css.contains("--disc:min(320px,44vh)") && css.contains("--disc:min(360px,48vh)") &&
            css.contains("--disc:min(232px,60vw,40vh)"))
        assertTrue("封套配平+双钮对齐轴心",
            css.contains("left:calc(50% - var(--disc)*.59)") &&
            css.contains("left:calc(50% + var(--disc)*.09)"))
        assertTrue("双封面65%中心标保留", css.contains(".lf-disc-inner { width: 65%"))
        val dimens = main("res/values/dimens.xml")
        assertTrue("Android 唱片缩小 combo 310→273dp", dimens.contains(
            "<dimen name=\"player_combo\">273dp</dimen>"))
    }

    @Test
    fun adminConsoleRowAdminOnly() {
        val html = root("ui/app/index.html")
        assertTrue("后台图标形态（第十八轮去文字）", html.contains("admin-tile") && html.contains("adm-shield") &&
            html.contains("data-admin-entry hidden"))
        val css = root("ui/app/assets/app.css")
        assertTrue("高44圆角12非胶囊", css.contains("a.admin-entry{\n  height:44px") ||
            css.contains("height:44px;padding:0 12px 0 8px"))
        val js = root("ui/app/assets/app.js")
        assertTrue("仅管理员放出", js.contains("isAdminAccount") && js.contains("applyAdminEntry"))
    }

    @Test
    fun specNormalization() {
        val css = root("ui/app/assets/app.css")
        assertTrue("纯黑白清零", !css.contains("#fff;") && !css.contains("#fff}") &&
            !css.contains("color:#fff") && !css.contains("#000;"))
        assertTrue("transition all 清零", !css.contains("transition:all") &&
            !css.contains("transition: all"))
        assertTrue("tabular-nums 铁律", css.contains("body{font-variant-numeric:tabular-nums}"))
        val js = root("ui/app/assets/app.js")
        assertTrue("emoji 图标清零", !js.contains("🌐") && !js.contains("🔍") &&
            !js.contains("🚀") && !js.contains("🗑"))
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v50", root("ui/app/sw.js").contains("gusi-v50"))
        assertTrue("网页 v1.0.73", root("ui/app/assets/app.js").contains("网页 v1.0.73"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 64") && gradle.contains("versionName = \"1.0.63\""))
    }
}
