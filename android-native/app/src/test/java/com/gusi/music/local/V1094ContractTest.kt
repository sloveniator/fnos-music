package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** 第三十八轮契约：风格页无边界/标题上移/中心唱片/14 常见曲风 + 注册双钮。 */
class V1094ContractTest {
    private fun read(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText().orEmpty()
    }

    @Test
    fun borderlessStylePickerAndRegisterButtons() {
        val css = read("ui/app/assets/app.css")
        assertTrue(css.contains("GUSI_V1094_R38"))
        assertTrue(css.contains(".style-disc-bars"))
        val js = read("ui/app/assets/app.js")
        assertTrue(js.contains("style-picker-head"))
        assertTrue(!js.contains("'新世纪'"))
        val html = read("ui/app/index.html")
        assertTrue(html.contains("id=\"reg-cancel\""))
        assertTrue(!html.contains("注 册 并 登 录"))
        val prefs = read("server/src/user/prefs.ts")
        assertTrue(prefs.contains("LEGACY_STYLES"))
        val kt = read("android-native/app/src/main/java/com/gusi/music/local/ui/AccountActivity.kt")
        assertTrue(kt.contains("discBox"))
        assertTrue(!kt.contains("\"新世纪\""))
    }
}
