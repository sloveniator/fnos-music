package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.50 网页端契约：液态玻璃视觉层（chroma OKLCH 派生 · Paper Shaders MeshGradient 极光 · 封面取色）。 */
class V1050ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    @Test
    fun vendorAssetsLocalContract() {
        val index = root("ui/app/index.html")
        val glass = root("ui/app/assets/glass.js")
        assertTrue("chroma.js 本地自托管（不引外部 CDN）",
            File("../../ui/app/assets/vendor/chroma.min.js").exists() &&
                index.contains("assets/vendor/chroma.min.js") &&
                !index.contains("cdn.jsdelivr.net") && !index.contains("unpkg.com"))
        assertTrue("Paper Shaders 仅打入 MeshGradient 最小依赖",
            File("../../ui/app/assets/vendor/paper-shaders/shader-mount.js").exists() &&
                File("../../ui/app/assets/vendor/paper-shaders/shader-sizing.js").exists() &&
                File("../../ui/app/assets/vendor/paper-shaders/shader-utils.js").exists() &&
                File("../../ui/app/assets/vendor/paper-shaders/vertex-shader.js").exists() &&
                File("../../ui/app/assets/vendor/paper-shaders/shaders/mesh-gradient.js").exists() &&
                File("../../ui/app/assets/vendor/paper-shaders/LICENSE").exists() &&
                File("../../ui/app/assets/vendor/paper-shaders/NOTICE").exists())
        assertTrue("脚本加载顺序：chroma → glass → 动效层 → 应用",
            index.indexOf("assets/vendor/chroma.min.js").let { c ->
                c > 0 && c < index.indexOf("assets/glass.js") &&
                    index.indexOf("assets/glass.js") < index.indexOf("assets/gushi-motion.js") &&
                    index.indexOf("assets/gushi-motion.js") < index.indexOf("assets/app.js")
            })
        assertTrue("玻璃层动态 import 供应商模块并支持降级",
            glass.contains("VENDOR = 'assets/vendor/paper-shaders/'") &&
                glass.contains("meshGradientFragmentShader") && glass.contains("ShaderMount") &&
                glass.contains("is-fallback") && glass.contains("global.WebGL2RenderingContext"))
    }

    @Test
    fun chromaPaletteDerivationContract() {
        val glass = root("ui/app/assets/glass.js")
        assertTrue("以 --accent 为唯一色源，用 OKLCH 派生极光三色",
            glass.contains("chroma.oklch") && glass.contains("oklch = base.oklch()") &&
                glass.contains("--g-aurora-1") && glass.contains("--g-aurora-2") &&
                glass.contains("--g-aurora-3") && glass.contains("--g-deep"))
        assertTrue("主色上的文字颜色经 WCAG 对比度校验（白 / 近黑取高者）",
            glass.contains("chroma.contrast(base, white)") &&
                glass.contains("chroma.contrast(base, ink)") &&
                glass.contains("--g-on-accent") && glass.contains("'#0b1220'"))
        assertTrue("封面取色走 OKLab 平均色，且带跨域与竞态保护",
            glass.contains("chroma.average(cols, 'oklab')") &&
                glass.contains("crossOrigin") && glass.contains("state.coverUrl !== url"))
        assertTrue("深浅色与减少动效跟随系统，并提供着色器参数刷新",
            glass.contains("prefers-color-scheme: dark") && glass.contains("prefers-reduced-motion: reduce") &&
                glass.contains("mqDark.addEventListener('change'") && glass.contains("mqReduce.addEventListener('change'") &&
                glass.contains("function refreshSpeeds") && glass.contains("setUniforms(uniformsFor(kind))"))
    }

    @Test
    fun liquidGlassCssLayerContract() {
        val css = root("ui/app/assets/app.css")
        assertTrue("液态玻璃样式层带版本标记与令牌",
            css.contains("GUSI_V1050_LIQUID_GLASS_BEGIN") && css.contains("GUSI_V1050_LIQUID_GLASS_END") &&
                css.contains("--g-panel: rgba(255, 255, 255, .74)") &&
                css.contains("--g-spec: rgba(255, 255, 255, .96)") &&
                css.contains("--g-on-accent"))
        assertTrue("极光画布 + 流光描边 + 胶片颗粒",
            css.contains(".gusi-aurora {") && css.contains(".gusi-aurora.is-fallback") &&
                css.contains("@property --g-angle") && css.contains("@keyframes gusi-angle") &&
                css.contains("conic-gradient(from var(--g-angle)") && css.contains("feTurbulence"))
        assertTrue("全屏播放页为沉浸深色舞台，转盘与极光不依赖浅色主题",
            css.contains(".lyric-full {") && css.contains("--bg: #070A14") &&
                css.contains(".lyric-full .gusi-aurora") && css.contains(".lf-disc {"))
        assertTrue("减少动效下装饰动画静止但静态帧仍显示",
            css.contains("@media (prefers-reduced-motion: reduce)") && css.contains(".gusi-aurora { display: block !important; }"))
    }

    @Test
    fun motionLayerHandoffContract() {
        val motion = root("ui/app/assets/gushi-motion.js")
        val app = root("ui/app/assets/app.js")
        val css = root("ui/app/assets/app.css")
        assertTrue("旧 2D 光斑在玻璃层存在时让位，未加载时仍兜底",
            motion.contains("if (!global.GusiGlass) {") && motion.contains("mountLiquid(document.querySelector('#login'))"))
        assertTrue("皮肤切换与封面切换分别驱动令牌与取色刷新",
            app.contains("window.GusiGlass.refreshPalette") && app.contains("window.GusiGlass.setCover"))
        assertTrue("卡片 / 侧栏 / 底栏 / 浮层均为玻璃材质",
            css.contains(".sidebar {\n  background: linear-gradient(180deg, var(--g-glass-strong)") &&
                css.contains(".card, .fy-card, .fm-card, .set-card, .dl-card, .coll-hero, .bcard {") &&
                css.contains("#player .icon-btn.play") && css.contains(".daily-quote {"))
    }

    @Test
    fun cacheVersionAndPreviewContract() {
        val sw = root("ui/app/sw.js")
        val css = root("ui/app/assets/app.css")
        assertTrue("Service Worker 缓存版本递增至 gusi-v31 并预缓存玻璃层",
            sw.contains("gusi-v31") && sw.contains("./assets/glass.js") &&
                sw.contains("./assets/vendor/chroma.min.js"))
        assertTrue("液态玻璃层未改动任何既有几何基线（侧栏宽度 / FM 大卡 / 转盘）",
            css.contains("--side-w: 238px") && css.contains("height: 124px") &&
                css.contains("width: 144px; height: 96px") && css.contains("width: min(360px, 68vh); height: min(360px, 68vh)"))
        assertTrue("存在 v1050 验收脚本", File("../../tools/preview-v1050.mjs").exists())
    }
}
