package com.gusi.music.local
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
/** 第四十五轮契约：logo 几何居中对称 + 6款日间背景逐款特色。 */
class V1101ContractTest {
    private fun read(path: String): String =
        listOf(File(path), File("../$path"), File("../../$path")).firstOrNull { it.exists() }?.readText().orEmpty()
    @Test fun logoCenteredAndDaylightBackgrounds() {
        val html = read("ui/app/index.html")
        assertTrue(html.contains("M32.89 11.3A15.5 15.5 0 1 0 32.89 36.7"))
        assertTrue(!html.contains("M38.5 15.5"))
        val css = read("ui/app/assets/app.css")
        assertTrue(css.contains("第四十五轮：logo 几何居中"))
        for (skin in listOf("neon","midnight","graphite","celadon","moss","cafe"))
            assertTrue(css.contains("data-skin=\"$skin\"] body"))
    }
}
