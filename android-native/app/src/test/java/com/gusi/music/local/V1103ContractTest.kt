package com.gusi.music.local
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
/** 第四十七轮契约：日间定版霓虹B冰蓝银+青瓷B月白青+其余v4，无线条极光mesh+噪点+磨玻璃。 */
class V1103ContractTest {
    private fun read(path: String): String =
        listOf(File(path), File("../$path"), File("../../$path")).firstOrNull { it.exists() }?.readText().orEmpty()
    @Test fun daylightFinal() {
        val css = read("ui/app/assets/app.css")
        assertTrue(css.contains("第四十七轮日间定版"))
        assertTrue(css.contains("#E6EBF1") && css.contains("#2F6F9F"))
        assertTrue(css.contains("#EDF3EE") && css.contains("#3E7C6B"))
        assertTrue(css.contains("feTurbulence"))
        assertTrue(css.contains("blur(22px) saturate(1.45)"))
    }
}
