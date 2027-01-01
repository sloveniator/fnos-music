package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.52 网页端契约：全站控件画风统一为「软 3D 果冻」风格（品牌色实心主按钮 + 纯色线条图标 + 内高光）。 */
class V1052ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    @Test
    fun jellyStyleLayerContract() {
        val css = root("ui/app/assets/app.css")
        assertTrue("样式层带版本标记与软胶囊令牌",
            css.contains("GUSI_V1052_JELLY_UNIFY_BEGIN") && css.contains("GUSI_V1052_JELLY_UNIFY_END") &&
                css.contains("--g-jelly-hi") && css.contains("--g-jelly-shadow") &&
                css.contains("--g-jelly-brand-shadow"))
        assertTrue("播放键为品牌色实心圆（无蓝白玻璃渐变），上一首/下一首为纯色线条图标",
            css.contains("#player .icon-btn.play,\n.lf-btns .icon-btn.play {") &&
                css.contains("background: var(--accent);") &&
                css.contains("#player .ctrls .icon-btn:not(.play)") &&
                css.contains(".lf-btns .icon-btn:not(.play)"))
        assertTrue("左侧导航选中态为实心品牌软胶囊",
            css.contains(".nav a.on {") && css.contains("background: var(--accent);") &&
                css.contains(".nav a.on::before { display: none; }"))
        assertTrue("设置按钮 primary 与皮肤色卡/开关同为实心品牌高亮",
            css.contains(".btn.primary, .login-card button, .dlg-btns .primary {") &&
                css.contains(".skin-swatch.on {") && css.contains(".set-toggle input:checked ~ .set-toggle-track {"))
        assertTrue("深浅色各有一套内高光/暗边令牌",
            css.contains("@media (prefers-color-scheme: dark)") && css.contains("--g-jelly-hi: rgba(255, 255, 255, .30)"))
    }

    @Test
    fun cacheVersionPreservedContract() {
        val sw = root("ui/app/sw.js")
        assertTrue("缓存版本递增至 gusi-v38（v1.0.55 皮肤同步）", sw.contains("gusi-v38"))
        assertTrue("存在 v1052 相关验收脚本", File("../../tools/preview-v1051.mjs").exists())
    }
}
