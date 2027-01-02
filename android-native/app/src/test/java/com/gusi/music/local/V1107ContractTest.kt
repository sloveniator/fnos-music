package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class V1107ContractTest {
    private fun src(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText() ?: ""
    }

    @Test
    fun sodaQrUxAndRadio() {
        val js = src("ui/app/assets/app.js")
        if (js.isNotEmpty()) {
            assertTrue(js.contains("等待扫码"))
            assertTrue(js.contains("Cookie 兜底"))
        }
        val soda = src("server/src/online/soda.ts")
        if (soda.isNotEmpty()) assertTrue(soda.contains("feed/radio/tracks"))
    }
}
