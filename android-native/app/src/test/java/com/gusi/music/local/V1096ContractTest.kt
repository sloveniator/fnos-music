package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** 第四十轮契约：选中放大 + 风格音效/爆发 + 碰撞推挤。 */
class V1096ContractTest {
    private fun read(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText().orEmpty()
    }

    @Test
    fun selectGrowSfxPush() {
        val css = read("ui/app/assets/app.css")
        assertTrue(css.contains("GUSI_V1096_R40"))
        assertTrue(css.contains(".style-chip.on{scale:1.09"))
        val js = read("ui/app/assets/app.js")
        assertTrue(js.contains("STYLE_SFX"))
        assertTrue(js.contains("layoutPush"))
        assertTrue(js.contains("guofeng"))
        val kt = read("android-native/app/src/main/java/com/gusi/music/local/ui/AccountActivity.kt")
        assertTrue(kt.contains("ToneGenerator"))
        assertTrue(kt.contains("layoutPush"))
    }
}
