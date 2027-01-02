package com.gusi.music.local
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
/** 第四十二轮契约：皮肤定版6款日夜成对全表面同温。 */
class V1098ContractTest {
    private fun read(path: String): String =
        listOf(File(path), File("../$path"), File("../../$path")).firstOrNull { it.exists() }?.readText().orEmpty()
    @Test fun sixSkinsDayNight() {
        val css = read("ui/app/assets/app.css")
        assertTrue(css.contains("第四十二轮皮肤定版"))
        listOf("midnight","graphite","celadon","moss","cafe").forEach { assertTrue(css.contains(it)) }
        assertTrue(!css.contains("data-skin=\"obsidian\""))
        val js = read("ui/app/assets/app.js")
        assertTrue(js.contains("午夜唱片店") && js.contains("咖啡馆木纹"))
        val kt = read("android-native/app/src/main/java/com/gusi/music/local/ui/Skin.kt")
        assertTrue(kt.contains("青瓷釉") && kt.contains("\"obsidian\" to \"graphite\""))
    }
}
