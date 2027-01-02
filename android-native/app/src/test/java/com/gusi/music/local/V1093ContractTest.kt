package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** 第三十七轮契约：径向扩散 20 标签三圈 + 后台底部纯符号圆钮。 */
class V1093ContractTest {
    private fun read(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText().orEmpty()
    }

    @Test
    fun radialStyleCloudAndAdminOrbs() {
        val css = read("ui/app/assets/app.css")
        assertTrue(css.contains("GUSI_V1093_R37"))
        assertTrue(css.contains(".style-ring.ring2"))
        val js = read("ui/app/assets/app.js")
        assertTrue(js.contains("'影视原声', '儿歌', '戏曲'"))
        val adminHtml = read("ui/dist/index.html")
        assertTrue(adminHtml.contains("class=\"side-orb\""))
        assertTrue(!adminHtml.contains("← 应用"))
        val prefs = read("server/src/user/prefs.ts")
        assertTrue(prefs.contains("'R&B', '金属', '乡村', '蓝调'"))
        val kt = read("android-native/app/src/main/java/com/gusi/music/local/ui/AccountActivity.kt")
        assertTrue(kt.contains("39 to 11, 64 to 12, 83 to 31"))
    }
}
