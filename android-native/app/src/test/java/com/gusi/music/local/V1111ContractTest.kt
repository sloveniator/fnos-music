package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class V1111ContractTest {
    private fun src(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText() ?: ""
    }

    @Test
    fun sodaTierSilent() {
        val app = src("ui/app/assets/app.js")
        if (app.isNotEmpty()) {
            // 账号旁只显非会员/会员，无解锁/拒绝/解锁范围提示
            assertTrue(app.contains("' · 非会员'"))
            assertFalse(app.contains("解锁 VIP"))
            assertFalse(app.contains("普通账号：FM"))
            assertFalse(app.contains("汽水解析失败，跳下一首"))
        }
        val soda = src("server/src/online/soda.ts")
        if (soda.isNotEmpty()) {
            assertFalse(soda.contains("会员账号登录后解锁完整版"))
            assertTrue(soda.contains("汽水：该曲不可播"))
        }
    }
}
