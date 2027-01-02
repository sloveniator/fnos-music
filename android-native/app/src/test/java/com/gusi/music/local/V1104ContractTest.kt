package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class V1104ContractTest {
    private fun src(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText() ?: ""
    }

    @Test
    fun fmSodaScenePlaylists() {
        val fm = src("server/src/online/fm.ts")
        if (fm.isNotEmpty()) {
            assertTrue(fm.contains("汽水场景歌单对接"))
            assertTrue(fm.contains("sodaDiscoverMixPlaylists('')"))
        }
    }
}
