package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class V1112ContractTest {
    private fun src(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText() ?: ""
    }

    @Test
    fun fmRealSceneStream() {
        val soda = src("server/src/online/soda.ts")
        if (soda.isNotEmpty()) {
            // 真场景歌流本体路径：pc/feed/song-tab + scene_mode_id
            assertTrue(soda.contains("/luna/pc/feed/song-tab"))
            assertTrue(soda.contains("scene_mode_id"))
            assertTrue(soda.contains("sodaSceneTracks"))
        }
        val fm = src("server/src/online/fm.ts")
        if (fm.isNotEmpty()) {
            // 45 真场景：删自拟 gusi 频道、补抖音漫游、不再 slice 凑 48
            assertFalse(fm.contains("scene_mode_gusi_"))
            assertTrue(fm.contains("scene_mode_douyin_roam"))
            assertFalse(fm.contains("slice(0, FALLBACK_CHANNELS.length)"))
            assertTrue(fm.contains("真场景歌流优先"))
        }
    }
}
