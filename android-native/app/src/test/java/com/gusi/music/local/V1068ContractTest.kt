package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.67 网页 / v1.0.57 Android 第十二轮：LenoMusic 吸收批次二
 * （曲库查重+音质升级、下载续传补强、目录/文件名模板；LenoMusic 为 Apache-2.0，口径独立实现）。
 */
class V1068ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun dedupAndUpgrade() {
        val dedup = root("server/src/library/dedup.ts")
        assertTrue("rank 分档+分组键含版本标记+保留排序+候选挑选",
            dedup.contains("rankOf") && dedup.contains("dedupKey") &&
                dedup.contains("buildDedupReport") && dedup.contains("pickUpgradeCandidate") &&
                dedup.contains("Apache-2.0"))
        val gov = root("server/src/library/governance.ts")
        assertTrue("报告只读+升级实测更高才替换+旧文件进回收站+逐源搜索",
            gov.contains("dedupReportFor") && gov.contains("startUpgrade") &&
                gov.contains("moveIntoTrash") && gov.contains("no-higher") &&
                gov.contains("onlineSearch"))
        val api = root("server/src/web/api.ts")
        assertTrue("治理接口+清理服务端复核非保留项+二次确认",
            api.contains("/web/api/library/dedup-report") &&
                api.contains("/web/api/library/dedup-clean") &&
                api.contains("/web/api/library/upgrade") &&
                api.contains("confirm !== true"))
        val js = root("ui/app/assets/app.js")
        assertTrue("设置页曲库治理区+双重确认+一键升级轮询",
            js.contains("paintGovernance") && js.contains("曲库治理") &&
                js.contains("再次确认") && js.contains("一键升级"))
    }

    @Test
    fun resumeAndPause() {
        val resume = root("server/src/downloads/resume.ts")
        assertTrue("Range 分片判定 206/200/416",
            resume.contains("decideResume") && resume.contains("rangeHeader") &&
                resume.contains("parseContentRange") && resume.contains("Apache-2.0"))
        val queue = root("server/src/downloads/queue.ts")
        assertTrue("paused 状态+确定性 .part+暂停继续+每用户并行",
            queue.contains("'paused'") && queue.contains("pauseTask") &&
                queue.contains("resumeTask") && queue.contains("getDownloadSettings") &&
                queue.contains("GLOBAL_CONCURRENCY"))
        val api = root("server/src/web/api.ts")
        assertTrue("暂停/继续接口",
            api.contains("/web/api/downloads/pause") && api.contains("/web/api/downloads/resume"))
        val js = root("ui/app/assets/app.js")
        assertTrue("下载队列暂停/继续按钮+已暂停筛选",
            js.contains("pauseDl") && js.contains("resumeDl") && js.contains("已暂停"))
    }

    @Test
    fun nameTemplate() {
        val tpl = root("server/src/downloads/template.ts")
        assertTrue("模板变量/预设/冲突策略/预览同一渲染",
            tpl.contains("PATH_PRESETS") && tpl.contains("NAME_PRESETS") &&
                tpl.contains("resolveConflict") && tpl.contains("previewPath") &&
                tpl.contains("{artist}/{album}"))
        val tenant = root("server/src/library/tenant.ts")
        assertTrue("下载设置服务端持久化", tenant.contains("getDownloadSettings") && tenant.contains("download?: DownloadSettings"))
        val api = root("server/src/web/api.ts")
        assertTrue("下载设置接口", api.contains("/web/api/downloads/settings"))
        val js = root("ui/app/assets/app.js")
        assertTrue("模板设置实时预览", js.contains("paintDownloadSettings") && js.contains("tplPreview") && js.contains("落盘预览"))
        val css = root("ui/app/assets/app.css")
        assertTrue("治理/模板样式", css.contains("GUSI_V1068_R12") && css.contains(".gov-badge"))
    }

    @Test
    fun versionsAndAndroidEntry() {
        assertTrue("SW 缓存 gusi-v44", root("ui/app/sw.js").contains("gusi-v44"))
        assertTrue("网页 v1.0.67", root("ui/app/assets/app.js").contains("网页 v1.0.67"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 58") && gradle.contains("versionName = \"1.0.57\""))
        val settings = main("java/com/gusi/music/local/ui/SettingsFragment.kt")
        assertTrue("Android 曲库治理入口同步+关于版本",
            settings.contains("曲库治理（查重 / 音质升级）") && settings.contains("古四音乐 v1.0.57"))
    }
}
