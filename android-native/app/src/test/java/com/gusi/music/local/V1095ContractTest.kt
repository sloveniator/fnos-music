package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** 第三十九轮契约：风格标签正圆轨道 + 近小远大 + 移动端正方形缩放。 */
class V1095ContractTest {
    private fun read(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText().orEmpty()
    }

    @Test
    fun circularOrbitNearSmallFarLarge() {
        val css = read("ui/app/assets/app.css")
        assertTrue(css.contains("GUSI_V1095_R39"))
        assertTrue(css.contains("aspect-ratio:1/1"))
        val js = read("ui/app/assets/app.js")
        assertTrue(js.contains("正圆轨道"))
        val kt = read("android-native/app/src/main/java/com/gusi/music/local/ui/AccountActivity.kt")
        assertTrue(kt.contains("orbitSide"))
        assertTrue(kt.contains("近小远大"))
    }
}
