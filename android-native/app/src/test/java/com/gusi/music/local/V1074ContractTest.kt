package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.73 网页 / v1.0.63 Android 第十八轮：分形态真适配（车机专属构图/
 * 平板双列/桌面舞台/竖屏拇指区）+ 后台纯图形图标钮 + 动效成熟化。
 */
class V1074ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun carLayoutNotFlattened() {
        val css = root("ui/app/assets/app.css")
        assertTrue("车机 grid 重排", css.contains("GUSI_V1073_R18") &&
            css.contains("grid-template-columns:minmax(300px,42%) 1fr") &&
            css.contains(".lyric-full .lf-stage{display:contents}"))
        assertTrue("唱片按高度 62vh + 触控≥56 + 曲名26",
            css.contains("--disc:min(62vh,36vw)") &&
            css.contains(".lyric-full .lf-orb{width:56px;height:56px}") &&
            css.contains(".lyric-full .lf-orb.play{width:72px;height:72px}") &&
            css.contains("#lf-title{font-size:26px"))
        assertTrue("车机控件最少：专辑行/皮肤点隐藏",
            css.contains(".lyric-full .lf-album{display:none}") &&
            css.contains(".lyric-full .lf-skins{display:none}"))
        val land = main("res/values-land/dimens.xml")
        val h480 = main("res/values-h480dp-land/dimens.xml")
        assertTrue("Android 横屏大唱片大触控",
            land.contains("<dimen name=\"player_cover\">172dp</dimen>") &&
            land.contains("<dimen name=\"player_slot_btn\">56dp</dimen>") &&
            h480.contains("<dimen name=\"player_cover\">156dp</dimen>") &&
            h480.contains("<dimen name=\"player_bottom_btn\">56dp</dimen>"))
    }

    @Test
    fun adminIconOnlyAdminOnly() {
        val html = root("ui/app/index.html")
        assertTrue("盾牌+滑杆纯图形无文字", html.contains("adm-shield") &&
            html.contains("adm-dot") && !html.contains("admin-label") &&
            html.contains("data-admin-entry hidden") &&
            html.contains("aria-label=\"系统后台管理\""))
        val js = root("ui/app/assets/app.js")
        assertTrue("仅管理员放出", js.contains("isAdminAccount") && js.contains("applyAdminEntry"))
    }

    @Test
    fun motionBudget() {
        val css = root("ui/app/assets/app.css")
        assertTrue("动效表落地", css.contains("r18-route-in .22s") &&
            css.contains("r18-sheet-in .26s cubic-bezier(.32,.72,0,1)") &&
            css.contains("r18-lf-expand .28s") &&
            css.contains("r18-cover-swap .16s"))
        assertTrue("reduced 降速不关", css.contains("animation-duration:.4s"))
        val motion = root("ui/app/assets/gushi-motion.js")
        assertTrue("弹簧降速降幅", motion.contains("duration: ((opts && opts.duration) || 320) * 1.5"))
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v50", root("ui/app/sw.js").contains("gusi-v50"))
        assertTrue("网页 v1.0.73", root("ui/app/assets/app.js").contains("网页 v1.0.73"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 64") && gradle.contains("versionName = \"1.0.63\""))
    }
}
