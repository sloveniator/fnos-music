package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.53 网页端契约：Apple HIG Layout 语义令牌 + 统一磨玻璃层级 + 5 套差异化皮肤。 */
class V1053ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    @Test
    fun higGlassLayerContract() {
        val css = root("ui/app/assets/app.css")
        assertTrue("样式层带版本标记与 4 级磨玻璃令牌",
            css.contains("GUSI_V1053_HIG_REFACTOR_BEGIN") && css.contains("GUSI_V1053_HIG_REFACTOR_END") &&
                css.contains("--g-blur-l1") && css.contains("--g-blur-l2") && css.contains("--g-blur-l3") &&
                css.contains("--glass-a1") && css.contains("--g-lift-1"))
        assertTrue("全屏控件合并为单一玻璃面板（v1.0.56，一个容器/圆角/描边/阴影）",
            css.contains(".lyric-full .lf-panel {") && css.contains("GUSI_V1056_PLAYER_PANEL_BEGIN") &&
                css.contains("border-radius: 28px"))
        assertTrue("面板内经典三段：曲目行/波形进度行/传输行（左模式中传输右音效音量）",
            css.contains(".lf-track-row") && css.contains("grid-template-columns: 1fr auto 1fr") &&
                css.contains(".lf-transport"))
        assertTrue("全站卡片/浮层/侧栏/底栏统一到同一玻璃层级令牌",
            css.contains(".card, .fy-card, .fm-card, .set-card, .dl-card, .coll-hero, .bcard, .set-section, .daily-quote {") &&
                css.contains(".menu, .modal-card, .dialog-box, .queue, .sfx-panel, .user-menu, .help-card, .kb-card, .toast {"))
    }

    @Test
    fun fiveSkinsContract() {
        // v1.0.55 更新：皮肤同步为与 Android 一致的 6 款（vinyl 默认无 data-skin）
        val css = root("ui/app/assets/app.css")
        val app = root("ui/app/assets/app.js")
        val glass = root("ui/app/assets/glass.js")
        assertTrue("6 套皮肤各有独立辅助色 --skin-aux 与氛围色 --skin-amb",
            css.contains(":root[data-skin=\"klein\"]") && css.contains("--skin-aux") && css.contains("--skin-amb") &&
                css.contains(":root[data-skin=\"burgundy\"]") && css.contains(":root[data-skin=\"mint\"]") &&
                css.contains(":root[data-skin=\"coral\"]") && css.contains(":root[data-skin=\"aurora\"]") &&
                css.contains("--skin-amb-glow"))
        assertTrue("辅助色与氛围色为静态令牌（liquid_b/hero），glass 不再内联覆盖",
            css.contains("--skin-aux: #B99B51") && glass.contains("var aux = global.chroma.oklch") &&
                !glass.contains("set('--skin-aux', out.aux)"))
        assertTrue("6 套皮肤命名清晰（黑胶暖金/克莱因蓝/勃艮第/薄荷苏打/落日珊瑚/极光紫绿）",
            app.contains("name: '黑胶暖金'") && app.contains("name: '克莱因蓝'") && app.contains("name: '勃艮第'") &&
                app.contains("name: '薄荷苏打'") && app.contains("name: '落日珊瑚'") && app.contains("name: '极光紫绿'"))
        assertTrue("皮肤只换色彩身份、不换结构（设置提示文案已更新）",
            app.contains("每套皮肤有独立的主色、辅助色与背景氛围"))
    }

    @Test
    fun cacheVersionPreservedContract() {
        val sw = root("ui/app/sw.js")
        assertTrue("缓存版本递增至 gusi-v35（v1.0.55 皮肤同步）", sw.contains("gusi-v35"))
        assertTrue("存在全屏播放页验收脚本", File("../../tools/preview-v1051.mjs").exists())
    }
}
