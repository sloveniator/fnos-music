package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.70 网页 / v1.0.60 Android 第十五轮：音源体系分层
 * （LenoMusic sources.bin 为 LenoLang 字节码不可移植→补 QQ 内置源同覆盖；
 * 内置源优先先行窗、洛雪外置兜底；预取下两首、断流换源续播）。
 */
class V1071ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun qqBuiltinSource() {
        val qq = root("server/src/online/qq.ts")
        assertTrue("QQ 内置源独立实现", qq.contains("qqSearch") && qq.contains("qqPlayUrl") && qq.contains("qqLyric"))
        val idx = root("server/src/online/index.ts")
        assertTrue("QQ 注册内置源组", idx.contains("id: 'qq', name: 'QQ音乐'") && idx.contains("tier: 'builtin'"))
        val lib = root("server/src/library/index.ts")
        assertTrue("QQ 默认启用+存量迁移", lib.contains("'kg', 'qq', 'soda'") && lib.contains("qqSeeded"))
    }

    @Test
    fun builtinFirstLxFallback() {
        val idx = root("server/src/online/index.ts")
        assertTrue("内置先行窗+失败兜底",
            idx.contains("builtinHeadStartMs") && idx.contains("startFallback") &&
                idx.contains("内置源未整曲胜出"))
        val js = root("ui/app/assets/app.js")
        assertTrue("网页预取下两首+断流续播+分层状态行",
            js.contains("[1, 2].forEach") && js.contains("正在换源续播") &&
                js.contains("内置源优先") && js.contains("洛雪外置源兜底"))
        val svc = main("java/com/gusi/music/local/playback/PlaybackService.kt")
        assertTrue("Android 断流换源续播", svc.contains("stallRetryTrackId") && svc.contains("正在换源续播"))
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v47", root("ui/app/sw.js").contains("gusi-v47"))
        assertTrue("网页 v1.0.70", root("ui/app/assets/app.js").contains("网页 v1.0.70"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 61") && gradle.contains("versionName = \"1.0.60\""))
    }
}
