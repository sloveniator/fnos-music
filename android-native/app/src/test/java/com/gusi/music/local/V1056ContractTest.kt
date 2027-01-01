package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.55 网页端契约：三入口皮肤同步为与 Android 一致的 6 款 + 旧 id 迁移 + 缓存递增。 */
class V1056ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    private val explicit = listOf("klein", "burgundy", "mint", "coral", "aurora")

    @Test
    fun threeEntriesShareSixSkins() {
        for (path in listOf("ui/app/assets/app.css", "ui/dist/assets/admin.css", "ui/share/share.css")) {
            val css = root(path)
            for (skin in explicit) {
                assertTrue("$path 缺少皮肤 $skin", css.contains(":root[data-skin=\"$skin\"]"))
            }
            // 默认黑胶暖金 vinyl 无 data-skin，:root 即默认款（浅色 accent #8A5A00）
            assertFalse("$path 不应有 data-skin=vinyl", css.contains("[data-skin=\"vinyl\"]"))
            assertTrue("$path 默认款 accent 应为黑胶暖金", css.contains("--md-primary: #8A5A00"))
            assertTrue("$path 应含 v1.0.55 皮肤标记", css.contains("v1.0.55"))
            for (legacy in listOf("teal", "blue", "indigo", "rose", "amber")) {
                assertFalse("$path 残留旧皮肤 $legacy", css.contains("[data-skin=\"$legacy\"]"))
            }
        }
    }

    @Test
    fun exactPaletteValuesSynced() {
        val app = root("ui/app/assets/app.css")
        // palette.json 精确值：klein 浅 accent、aurora 深 accent2、coral 浅 soft、mint 深 row
        assertTrue("klein 浅 accent", app.contains("--md-primary: #002FA7"))
        assertTrue("aurora 深 accent2", app.contains("--accent2: #1BB81B"))
        assertTrue("coral 浅 soft", app.contains("--md-primary-container: #FFE7E0"))
        assertTrue("mint 深 row", app.contains("--md-secondary-container: #03342B"))
        assertTrue("vinyl liquid 三色", app.contains("--tone-liquid-a: #E8A683") &&
            app.contains("--tone-liquid-b: #B99B51") && app.contains("--tone-liquid-c: #E9CCA2"))
    }

    @Test
    fun legacyMigrationAndDefaultVinyl() {
        val js = root("ui/app/assets/app.js")
        assertTrue("默认款 vinyl", js.contains("const DEFAULT_SKIN = 'vinyl'"))
        assertTrue("旧 id 迁移映射与 Android 一致",
            js.contains("teal: 'mint'") && js.contains("blue: 'klein'") &&
                js.contains("indigo: 'aurora'") && js.contains("rose: 'burgundy'") &&
                js.contains("amber: 'vinyl'"))
        assertTrue("vinyl 无 data-skin", js.contains("if (valid === 'vinyl') delete document.documentElement.dataset.skin"))
        assertTrue("迁移结果写回 localStorage", js.contains("localStorage.setItem('gusi_skin', valid)"))
        for (path in listOf("ui/dist/assets/admin.js", "ui/share/share.js")) {
            val entry = root(path)
            assertTrue("$path 白名单为新 5 显式款",
                entry.contains("'klein', 'burgundy', 'mint', 'coral', 'aurora'"))
            assertTrue("$path 旧 id 迁移并写回",
                entry.contains("teal: 'mint'") && entry.contains("localStorage.setItem('gusi_skin', s)"))
        }
    }

    @Test
    fun swatchesGradientAndCacheBump() {
        val js = root("ui/app/assets/app.js")
        val css = root("ui/app/assets/app.css")
        assertTrue("设置页三色液态渐变色卡",
            js.contains("--swatch-a") && js.contains("--swatch-c") &&
                css.contains("linear-gradient(135deg, var(--swatch-a"))
        assertTrue("全屏播放页胶囊三色渐变",
            js.contains("--dot-a") && css.contains("linear-gradient(135deg, var(--dot-a"))
        assertTrue("Service Worker 缓存递增至 gusi-v36", root("ui/app/sw.js").contains("gusi-v36"))
        assertTrue("glass 不再内联覆盖静态 aux/amb",
            !root("ui/app/assets/glass.js").contains("set('--skin-aux', out.aux)"))
    }
}
