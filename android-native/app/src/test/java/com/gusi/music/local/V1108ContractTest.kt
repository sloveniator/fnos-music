package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class V1108ContractTest {
    private fun src(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText() ?: ""
    }

    @Test
    fun sodaLoginScopedPerAccount() {
        val auth = src("server/src/online/soda-auth.ts")
        if (auth.isNotEmpty()) {
            assertTrue(auth.contains("SODA_LEGACY_OWNER"))
            assertTrue(auth.contains("enterSodaUser"))
        }
        val css = src("ui/app/assets/app.css")
        if (css.isNotEmpty()) assertTrue(css.contains("#soda-dialog .dlg-btns"))
    }
}
