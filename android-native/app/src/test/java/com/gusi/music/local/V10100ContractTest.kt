package com.gusi.music.local
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
/** 第四十四轮契约：首页四卡图标底同族派生，无硬编码异色。 */
class V10100ContractTest {
    private fun read(path: String): String =
        listOf(File(path), File("../$path"), File("../../$path")).firstOrNull { it.exists() }?.readText().orEmpty()
    @Test fun homeCardGlyphSameFamily() {
        val css = read("ui/app/assets/app.css")
        assertTrue(css.contains("第四十四轮小修"))
        assertTrue(!css.contains(".hc-trend .hc-glyph{background:linear-gradient(135deg,#F59E0B"))
        assertTrue(!css.contains(".hc-love .hc-glyph{background:linear-gradient(135deg,#F472B6"))
        assertTrue(!css.contains(".hc-rec .hc-glyph{background:linear-gradient(135deg,#22D3EE"))
    }
}
