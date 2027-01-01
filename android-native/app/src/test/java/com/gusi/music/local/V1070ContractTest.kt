package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.69 网页 / v1.0.59 Android 第十四轮：聚合中心思想
 * （只允许云端下载与下载到本地不允许上传、导入单框兼容所有平台、
 * 下载设置只勾封面/歌词/命名顺序、全平台聚合搜索/广场/推荐）。
 */
class V1070ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun noUploadOnlyDownload() {
        val js = root("ui/app/assets/app.js")
        assertTrue("下载两入口命名清楚",
            js.contains("云端下载（到 NAS 曲库）") && js.contains("下载到本地（本机设备）"))
        assertTrue("网页无文件上传入口", !js.contains("type = 'file'") && !js.contains("选择文件"))
        val admin = root("ui/dist/assets/admin.js")
        assertTrue("管理端无上传入口", !admin.contains("btn-upload") && !admin.contains("up-file") && !admin.contains("us-file"))
        val lib = root("server/src/admin/library.ts")
        assertTrue("服务端上传接口拒绝", lib.contains("不允许上传") && lib.contains("403"))
    }

    @Test
    fun oneBoxImportAndBasicDownloadSettings() {
        val js = root("ui/app/assets/app.js")
        assertTrue("单框导入自动识别",
            js.contains("import-one") && js.contains("一框全兼容") &&
                js.contains("paintSpotifyImport(result,") && js.contains("paintListImport(result, text)"))
        assertTrue("下载设置只三项",
            js.contains("toggle('embedCover', '封面')") && js.contains("toggle('embedLyric', '歌词')") &&
                js.contains("歌名 - 歌手") && !js.contains("chipRow('目录'"))
        val tpl = root("server/src/downloads/template.ts")
        assertTrue("后端默认不按平台分目录",
            tpl.contains("embedCover") && tpl.contains("nameOrder") && !tpl.contains("按平台', tpl"))
    }

    @Test
    fun aggregationEverywhere() {
        val js = root("ui/app/assets/app.js")
        assertTrue("网页默认全平台聚合+无默认音源设置",
            js.contains("source: 'all'") && js.contains("全平台聚合") &&
                !js.contains("r9Row(grid, '默认音源'") && js.contains("source=all&limit=12"))
        val fy = root("server/src/library/for-you.ts")
        assertTrue("推荐全源召回去重", fy.contains("onlineSearchAll('song'"))
        val plaza = root("server/src/online/plaza.ts")
        assertTrue("广场全源交错", plaza.contains("source === 'all'"))
        val repo = main("java/com/gusi/music/local/online/OnlineRepository.kt")
        assertTrue("Android 聚合广场+集合搜索聚合",
            repo.contains("recPlaylistsAggregated") && repo.contains("全平台综合召回"))
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v46", root("ui/app/sw.js").contains("gusi-v47"))
        assertTrue("网页 v1.0.70", root("ui/app/assets/app.js").contains("网页 v1.0.70"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 61") && gradle.contains("versionName = \"1.0.60\""))
    }
}
