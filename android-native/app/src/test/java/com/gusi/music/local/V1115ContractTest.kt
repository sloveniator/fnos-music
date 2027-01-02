package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * 第五十九轮歌单播放提速：公网同批实测内置失败耗时+洛雪串行等待是首曲慢主因，
 * 非汽水源内置与洛雪零延迟竞速；汽水 FM 单源不变。洛雪竞速片段 2.5s 收尾，
 * deadline 定时器不得被首个结束的候选清掉。
 */
class V1115ContractTest {
    private fun src(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText() ?: ""
    }

    @Test
    fun builtinAndLxRaceWithZeroHeadStart() {
        val index = src("server/src/online/index.ts")
        if (index.isEmpty()) return
        assertTrue(index.contains("deps?.builtinHeadStartMs ?? 0"))
        assertFalse(index.contains("source === 'kg' ? 0 : 1500"))
        // FM 汽水单源定版不变
        assertTrue(index.contains("if (source === 'soda') return"))
    }

    @Test
    fun lxRacePreviewSettlesEarly() {
        val us = src("server/src/online/user-source.ts")
        if (us.isEmpty()) return
        assertTrue(us.contains("armPreviewTimer"))
        assertFalse(us.contains("pending--\n          clearTimeout(timer)"))
    }
}
