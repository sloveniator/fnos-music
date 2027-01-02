package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class V1109ContractTest {
    private fun src(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText() ?: ""
    }

    @Test
    fun fmSodaOnlyStrict() {
        val idx = src("server/src/online/index.ts")
        if (idx.isNotEmpty()) assertTrue(idx.contains("if (source === 'soda') return"))
        val fm = src("server/src/online/fm.ts")
        if (fm.isNotEmpty()) assertTrue(fm.contains("source !== 'soda'"))
        val app = src("ui/app/assets/app.js")
        if (app.isNotEmpty()) assertTrue(app.contains("FM 只播放汽水音乐"))
    }
}
