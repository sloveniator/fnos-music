package com.gusi.music.local

import android.graphics.Color
import com.gusi.music.local.ui.SkinPalette
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.util.Locale

/** v1.0.36：Atlassian 清爽防杂乱 × Taste / Chroma / Paper / Emil / Motion / GSAP 前端美化契约。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1036ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)
    private fun web(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    private fun hex(color: Int) = "#" + String.format(Locale.US, "%06X", color and 0xFFFFFF)

    @Test
    fun webEntriesApplyAtlassianClarityAndOneColorTokens() {
        val files = listOf("ui/app/assets/app.css", "ui/dist/assets/admin.css", "ui/share/share.css")
        for (path in files) {
            val css = web(path)
            assertTrue("$path 缺少 Atlassian 点号令牌",
                css.contains("--space.0: 0px") && css.contains("--space.100: 8px") &&
                    css.contains("--space.300: 24px") && css.contains("--space.400: 32px") &&
                    css.contains("--space.1000: 80px"))
            assertTrue("$path 缺少 OKLab 一色派生色阶", css.contains("--tone-50:") &&
                css.contains("--tone-700:") && css.contains("--tone-liquid-a:") &&
                css.contains("--tone-liquid-b:") && css.contains("--tone-liquid-c:"))
            assertTrue("$path 缺少 Emil/Motion 运动令牌",
                css.contains("--ease-out: cubic-bezier(.23, 1, .32, 1)") && css.contains("--dur-press: 140ms"))
            assertTrue("$path 缺少 reduced-motion 静止态", css.contains("@media (prefers-reduced-motion: reduce)"))
            assertTrue("$path 缺少清爽层标记",
                css.contains("GUSI_V1036_DESIGN_BEGIN") && css.contains("GUSI_V1036_DESIGN_END"))
            for (skin in listOf("green", "red", "blue", "pink", "obsidian", "violet", "ice")) {
                assertTrue("$path 缺少皮肤 $skin 的派生色", css.contains(":root[data-skin=\"$skin\"]"))
            }
        }
        val app = web("ui/app/assets/app.css")
        assertTrue("清爽层应收敛背景与阴影，取消多主题叠层杂乱",
            app.contains("html, body { background: var(--md-surface); }") &&
                app.contains("--elev-clean:") && app.contains("login-card::before { display: none; }"))
        assertTrue("清爽层应保留正文与渐变分离保证对比度",
            app.contains("color: var(--md-on-surface)") && app.contains("--md-primary: var(--tone-primary)"))
        assertTrue("分享页用 CSS 轻液态光泽（不新增静态资源）",
            web("ui/share/share.css").contains("@keyframes gusi-liquid-drift") &&
                web("ui/share/share.css").contains(".s-hero-art::before"))
    }

    @Test
    fun webMotionLayerIntegratesLiquidSpringAndScrollChoreography() {
        val motion = web("ui/app/assets/gushi-motion.js")
        assertTrue("动效模块需包含液态渐变、阻尼弹簧与滚动编排",
            motion.contains("function LiquidGradient") && motion.contains("function springCurve") &&
                motion.contains("function observeView") && motion.contains("IntersectionObserver"))
        assertTrue("液态渐变需 24fps 上限、离屏暂停与 reduced-motion 静止帧",
            motion.contains("1000 / 24") && motion.contains("document.hidden") &&
                motion.contains("prefers-reduced-motion: reduce"))
        assertTrue("弹簧参数遵循 Motion 阻尼弹簧",
            motion.contains("stiffness) || 380") && motion.contains("damping) || 30"))
        assertEquals("应用与后台共用同一份动效模块", motion, web("ui/dist/assets/gushi-motion.js"))
        val appHtml = web("ui/app/index.html").replace("\r", "")
        val adminHtml = web("ui/dist/index.html").replace("\r", "")
        assertTrue("消费者端在 app.js 之前加载动效模块",
            appHtml.indexOf("assets/gushi-motion.js") in 0 until appHtml.indexOf("assets/app.js"))
        assertTrue("后台在 admin.js 之前加载动效模块",
            adminHtml.indexOf("assets/gushi-motion.js") in 0 until adminHtml.indexOf("assets/admin.js"))
        val js = web("ui/app/assets/app.js")
        assertTrue("路由切换与提示接入滚动编排和弹簧弹层",
            js.contains("window.GusiMotion.observeView(view)") && js.contains("window.GusiMotion.springOpen(t)"))
        assertTrue("后台切换标签接入滚动编排",
            web("ui/dist/assets/admin.js").contains("window.GusiMotion.observeView(document.getElementById('tab-' + name))"))
    }

    @Test
    fun androidUsesOneColorPaletteLiquidBackdropAndSpringMotion() {
        val palette = read("java/com/gusi/music/local/ui/SkinPalette.kt")
        assertTrue("Android OKLab 派生与 Node 生成器同矩阵",
            palette.contains("0.4122214708") && palette.contains("pickInk") && palette.contains("fun derive"))
        val tealLight = SkinPalette.derive(Color.parseColor("#00695C"), false)
        assertEquals("网页与 Android 的 OKLab 色阶需完全一致：tone-700",
            "#005C4F", hex(tealLight.ramp[700]!!))
        assertEquals("网页与 Android 的 OKLab 色阶需完全一致：tone-50",
            "#DEFFF8", hex(tealLight.ramp[50]!!))
        assertTrue("一色派生整套液态渐变三色", tealLight.liquidA != tealLight.liquidB &&
            tealLight.liquidB != tealLight.liquidC)

        for (base in listOf("#00695C", "#175CD3", "#3949AB", "#B3265A", "#8A4B00")) {
            for (dark in listOf(false, true)) {
                val p = SkinPalette.derive(Color.parseColor(base), dark)
                assertTrue("$base dark=$dark 主色与前景对比度需 ≥4.5:1", p.primaryContrast >= 4.5)
                assertTrue("$base dark=$dark 明度阶梯需单调",
                    SkinPalette.relativeLuminance(p.ramp[50]!!) > SkinPalette.relativeLuminance(p.ramp[950]!!))
            }
        }

        val liquid = read("java/com/gusi/music/local/ui/LiquidGradientDrawable.kt")
        assertTrue("液态背景需 24fps 上限并响应系统动画开关（省电模式动效照常）",
            liquid.contains("42L") && !liquid.contains("isPowerSaveMode") &&
                liquid.contains("ANIMATOR_DURATION_SCALE") && liquid.contains("object LiquidBackdrop"))
        val motion = read("java/com/gusi/music/local/ui/Motion.kt")
        assertTrue("Motion 需支持可打断弹簧点按与缓出弹层",
            motion.contains("SpringInterpolator") && motion.contains("PathInterpolator(0.23f, 1f, 0.32f, 1f)") &&
                motion.contains("fun springTap") && motion.contains("fun sheetEnter"))
        assertTrue("动画资源齐备",
            File("src/main/res/anim/gusi_sheet_in.xml").exists() &&
                File("src/main/res/anim/gusi_sheet_out.xml").exists())
        val themes = read("res/values/themes.xml")
        for (attr in listOf("gusiToneOnPrimary", "gusiLiquidA", "gusiLiquidB", "gusiLiquidC")) {
            assertTrue("主题缺少 $attr", themes.contains("<attr name=\"$attr\" format=\"color\" />"))
        }
        assertTrue("空间令牌补齐 Atlassian 大档",
            read("res/values/dimens.xml").contains("<dimen name=\"space_800\">64dp</dimen>") &&
                read("res/values/dimens.xml").contains("<dimen name=\"space_1000\">80dp</dimen>"))
        assertTrue("播放页与账号页接入液态背景与弹簧反馈",
            read("java/com/gusi/music/local/ui/PlayerActivity.kt").contains("LiquidBackdrop.apply(this, b.root)") &&
                read("java/com/gusi/music/local/ui/PlayerActivity.kt").contains("Motion.springTap(b.playerFav)") &&
                read("java/com/gusi/music/local/ui/AccountActivity.kt").contains("Motion.sheetEnter(b.accountRoot)"))
        assertTrue("音乐库分区切换接入弹簧反馈",
            read("java/com/gusi/music/local/ui/PlaylistsFragment.kt").contains("Motion.springTap(b.libTabCreated)"))
        for (p in listOf("res/values/colors.xml", "res/values-notnight/colors.xml")) {
            val xml = read(p)
            assertTrue("$p 皮肤色需由单色派生且无重复",
                xml.contains("GUSI_SKINS_V1063_BEGIN") && xml.contains("skin_blue_liquid_a") &&
                    xml.indexOf("<color name=\"skin_blue_accent\"") == xml.lastIndexOf("<color name=\"skin_blue_accent\""))
        }
    }

    @Test
    fun versionIncrementedTo1036() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.42（code 40）",
            gradle.contains("versionCode = 54") && gradle.contains("versionName = \"1.0.50\""))
        assertTrue("关于弹窗同步 1.0.42",
            read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains(".setMessage(\"古四音乐 v1.0.51\")"))
        assertTrue("发布脚本同步 1.0.42",
            File("../tools/build-release-signed.bat").readText(Charsets.UTF_8).contains("gusi-music-local-1.0.51-release.apk"))
    }
}
