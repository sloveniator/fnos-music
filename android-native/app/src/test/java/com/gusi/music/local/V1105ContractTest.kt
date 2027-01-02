package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class V1105ContractTest {
    private fun src(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText() ?: ""
    }

    @Test
    fun sodaQrLogin() {
        val qr = src("server/src/online/soda-qr.ts")
        if (qr.isNotEmpty()) {
            assertTrue(qr.contains("汽水扫码登录"))
            assertTrue(qr.contains("aweme://authorizedy") || qr.contains("authorizedy"))
        }
    }
}
