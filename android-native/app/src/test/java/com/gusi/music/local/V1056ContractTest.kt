package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.55 网页端契约：三入口皮肤同步为与 Android 一致的 6 款 + 旧 id 迁移 + 缓存递增。 */
class V1056ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    private val explicit = listOf("green", "red", "blue", "pink", "obsidian", "violet", "ice")

    @Test
    fun threeEntriesShareSixSkins() {
        for (path in listOf("ui/app/assets/app.css", "ui/dist/assets/admin.css", "ui/share/share.css")) {
            val css = root(path)
            for (skin in explicit) {
                assertTrue("$path 缺少皮肤 $skin", css.contains(":root[data-skin=\"$skin\"]"))
            }
            // 默认霓虹电光 neon 无 data-skin，:root 即默认款
            assertFalse("$path 不应有 data-skin=neon", css.contains("[data-skin=\"neon\"]"))
            assertTrue("$path 默认款 accent 应为霓虹电光", css.contains("--md-primary: #116D8B"))
            assertTrue("$path 应含 v1.0.55 皮肤标记", css.contains("v1.0.55"))
            for (legacy in listOf("teal", "blue", "indigo", "rose", "amber")) {
                assertFalse("$path 残留旧皮肤 $legacy", css.contains("[data-skin=\"$legacy\"]"))
            }
        }
    }

    @Test
    fun exactPaletteValuesSynced() {
        val app = root("ui/app/assets/app.css")
        // palette.json 精确值：blue 浅 accent、violet 深 accent2、pink 浅 soft、green 深 row
        assertTrue("blue 浅 accent", app.contains("--md-primary: #0057E7"))
        assertTrue("violet 深 accent2", app.contains("--accent2: #10A9CC"))
        assertTrue("pink 浅 soft", app.contains("--md-primary-container: #FEE5EC"))
        assertTrue("green 深 row", app.contains("--md-secondary-container: #003517"))
        assertTrue("neon liquid 三色", app.contains("--tone-liquid-a: #86BCF5") &&
            app.contains("--tone-liquid-b: #B99B51") && app.contains("--tone-liquid-c: #E9CCA2"))
    }

    @Test
    fun legacyMigrationAndDefaultVinyl() {
        val js = root("ui/app/assets/app.js")
        assertTrue("默认款 neon", js.contains("const DEFAULT_SKIN = 'neon'"))
        assertTrue("旧 id 迁移映射与 Android 一致",
            js.contains("vinyl: 'neon'") && js.contains("klein: 'blue'") &&
                js.contains("aurora: 'violet'") && js.contains("burgundy: 'red'") &&
                js.contains("coral: 'pink'"))
        assertTrue("neon 无 data-skin", js.contains("if (valid === 'neon') delete document.documentElement.dataset.skin"))
        assertTrue("迁移结果写回 localStorage", js.contains("localStorage.setItem('gusi_skin', valid)"))
        for (path in listOf("ui/dist/assets/admin.js", "ui/share/share.js")) {
            val entry = root(path)
            assertTrue("$path 白名单为新 5 显式款",
                entry.contains("'green', 'red', 'blue', 'pink', 'obsidian', 'violet', 'ice'"))
            assertTrue("$path 旧 id 迁移并写回",
                entry.contains("vinyl: 'neon'") && entry.contains("localStorage.setItem('gusi_skin', s)"))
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
        assertTrue("Service Worker 缓存递增至 gusi-v40", root("ui/app/sw.js").contains("gusi-v40"))
        assertTrue("glass 不再内联覆盖静态 aux/amb",
            !root("ui/app/assets/glass.js").contains("set('--skin-aux', out.aux)"))
    }
}
