package com.gusi.music.local
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
/** 第四十三轮契约：logo 日夜同温 + 全站图标系统。 */
class V1099ContractTest {
    private fun read(path: String): String =
        listOf(File(path), File("../$path"), File("../../$path")).firstOrNull { it.exists() }?.readText().orEmpty()
    @Test fun logoAndIcons() {
        assertTrue(read("ui/app/index.html").contains("gusi-logo"))
        assertTrue(read("ui/app/assets/app.css").contains("第四十三轮图标系统"))
        assertTrue(!read("ui/app/assets/app.js").contains("'∞'"))
    }
}
