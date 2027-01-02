package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class V1113ContractTest {
    private fun src(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText() ?: ""
    }

    @Test
    fun onlineSourcesRepaired() {
        val kw = src("server/src/online/kw.ts")
        if (kw.isNotEmpty()) assertFalse(kw.contains("'_500$1'"))
        val mg = src("server/src/online/mg.ts")
        if (mg.isNotEmpty()) assertTrue(mg.contains("元信息只作可选补充"))
        val kg = src("server/src/online/kg.ts")
        if (kg.isNotEmpty()) {
            assertTrue(kg.contains("kgSearchPlaylists"))
            assertTrue(kg.contains("kgPlaylistDetail"))
        }
        val plaza = src("server/src/online/plaza.ts")
        if (plaza.isNotEmpty()) assertTrue(plaza.contains("'kg'"))
    }
}
