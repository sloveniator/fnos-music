package com.gusi.music.local
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
/** 第四十六轮契约：下载按钮只显示「下载客户端」。 */
class V1102ContractTest {
    private fun read(path: String): String =
        listOf(File(path), File("../$path"), File("../../$path")).firstOrNull { it.exists() }?.readText().orEmpty()
    @Test fun downloadButtonLabelOnly() {
        val html = read("ui/app/index.html")
        assertTrue(html.contains("<span class=\"sad-title\">下载客户端</span>"))
        assertTrue(!html.contains("下载安卓客户端"))
        assertTrue(!html.contains("Android APK"))
        assertTrue(!html.contains("side-app-dl-sub"))
        val js = read("ui/app/assets/app.js")
        assertTrue(!js.contains("hydrateAppDownloadSub"))
        assertTrue(html.contains("href=\"/api/app/download\""))
    }
}
