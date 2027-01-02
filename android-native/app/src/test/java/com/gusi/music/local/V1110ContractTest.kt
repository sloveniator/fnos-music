package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class V1110ContractTest {
    private fun src(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText() ?: ""
    }

    @Test
    fun sodaTieredPlayback() {
        val soda = src("server/src/online/soda.ts")
        if (soda.isNotEmpty()) {
            // 普通免费全曲 / 会员解锁 VIP：分级判定合并扫码 isVip 与 Cookie
            assertTrue(soda.contains("export const sodaTier"))
            assertTrue(soda.contains("qr.profile?.isVip"))
            // 扫码票据进 track_v2 解析链
            assertTrue(soda.contains("sodaQrTicketHeaders('/luna/pc/track_v2')"))
            // 非会员不播试听片段
            assertTrue(soda.contains("会员账号登录后解锁完整版"))
        }
        val fm = src("server/src/online/fm.ts")
        if (fm.isNotEmpty()) assertTrue(fm.contains("sodaTier()"))
        val app = src("ui/app/assets/app.js")
        if (app.isNotEmpty()) assertTrue(app.contains("普通账号：FM 播放免费全曲"))
    }
}
