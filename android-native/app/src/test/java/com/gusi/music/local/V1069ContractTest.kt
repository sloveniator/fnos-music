package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.68 网页 / v1.0.58 Android 第十三轮：界面简化
 * （歌单页纯净化只管自己的歌单、导入整合到设置页、已保存移首页、
 * 下载设置打勾 chips 紧凑化、通用设置下拉改 chips）。
 */
class V1069ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun playlistPagePureAndImportInSettings() {
        val js = root("ui/app/assets/app.js")
        assertTrue("歌单页只渲染自己的歌单+旧tab深链重定向",
            js.contains("第十三轮纯净化") && js.contains("want === 'import'") &&
                js.contains("location.replace('#/settings')") &&
                !js.contains("LIB_TABS"))
        assertTrue("导入整合到设置页一处（三类导入复用）",
            js.contains("paintImportSettings") && js.contains("paintImportInto(sec)") &&
                js.contains("paintSpotifyImport(area)") && js.contains("paintListImport(area)"))
        assertTrue("已保存移首页+歌手专辑独立页入口",
            js.contains("paintSavedMedia(v, { hideEmpty: true })") &&
                js.contains("routes['albums-list']") && js.contains("已保存到首页"))
    }

    @Test
    fun downloadSettingsChips() {
        val js = root("ui/app/assets/app.js")
        assertTrue("下载设置 chips 打勾+点选即保存+自定义展开",
            js.contains("chipRow('目录'") && js.contains("chipRow('文件名'") &&
                js.contains("set-chip") && js.contains("dlset-custom") &&
                js.contains("落盘预览"))
        assertTrue("通用设置下拉改 chips（语言/音源/地区）",
            js.contains("r9Row(grid, '默认音源', r9Segment") &&
                js.contains("r9Row(grid, '趋势地区', r9Segment") &&
                !js.contains("const srcSel") && !js.contains("const regSel"))
        val css = root("ui/app/assets/app.css")
        assertTrue("chips 样式", css.contains("GUSI_V1069_R13") && css.contains(".set-chip.on"))
    }

    @Test
    fun versionsAndAndroidEntry() {
        assertTrue("SW 缓存 gusi-v46", root("ui/app/sw.js").contains("gusi-v47"))
        assertTrue("网页 v1.0.70", root("ui/app/assets/app.js").contains("网页 v1.0.70"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 61") && gradle.contains("versionName = \"1.0.60\""))
        val settings = main("java/com/gusi/music/local/ui/SettingsFragment.kt")
        assertTrue("Android 导入整合入口+关于版本",
            settings.contains("导入歌单（平台链接 / Spotify / 清单文件）") &&
                settings.contains("古四音乐 v1.0.60"))
    }
}
