package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** 第三十六轮契约：饱满标签云（标题上移缩小/标签加大加密）+ 后台舞台画风。 */
class V1092ContractTest {
    private fun read(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText().orEmpty()
    }

    @Test
    fun styleCloudDenseAndAdminStage() {
        val css = read("ui/app/assets/app.css")
        assertTrue(css.contains("GUSI_V1092_R36"))
        assertTrue(css.contains(".style-chip.sz2{padding:22px 48px;font-size:26px}"))
        val admin = read("ui/dist/assets/admin.css")
        assertTrue(admin.contains("GUSI_V1092_R36"))
        assertTrue(admin.contains("--bg:#070B14"))
        val kt = read("android-native/app/src/main/java/com/gusi/music/local/ui/AccountActivity.kt")
        assertTrue(kt.contains("18 to 20, 50 to 17, 82 to 21"))
    }
}
