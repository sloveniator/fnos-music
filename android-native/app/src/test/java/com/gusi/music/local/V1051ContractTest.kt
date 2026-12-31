package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.51 网页端契约：全屏播放页「唱片与控件错落排布」（方形封套 + 黑胶唱片 + 皮肤色卡 + 波形播放卡 + 白色传输胶囊）。 */
class V1051ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    @Test
    fun fullPlayerDomContract() {
        val html = root("ui/app/index.html")
        assertTrue("封套、皮肤色卡与黑胶圆盘同处唱片舞台",
            html.contains("id=\"lf-skins\"") && html.contains("id=\"lf-sleeve-cover\"") &&
                html.contains("id=\"lf-disc-cover\"") && html.contains("class=\"lf-sleeve\""))
        assertTrue("底部拆分为正在播放卡与传输胶囊，含波形播放头与均衡器",
            html.contains("class=\"lf-card\"") && html.contains("id=\"lf-dock-title\"") &&
                html.contains("class=\"lf-dock-eq\"") && html.contains("class=\"seek-knob\"") &&
                html.contains("class=\"lf-sep\""))
    }

    @Test
    fun fullPlayerScriptContract() {
        val app = root("ui/app/assets/app.js")
        val glass = root("ui/app/assets/glass.js")
        assertTrue("封套与圆盘中心圆标共用当前曲目封面，标题同步到播放卡",
            app.contains("lf-sleeve-cover") && app.contains("lf-disc-cover") &&
                app.contains("lf-dock-title") && app.contains("syncLfSkins()"))
        assertTrue("色卡点击切皮肤，并输出品牌色令牌供波形/播放键取色",
            app.contains("buildLfSkins()") && app.contains("applySkin(s.id)") &&
                glass.contains("set('--g-brand', out.accent)"))
        assertTrue("均衡器跟随播放/暂停状态",
            app.contains("lf-dock-eq") && app.contains("is-paused"))
    }

    @Test
    fun fullPlayerVisualContract() {
        val css = root("ui/app/assets/app.css")
        assertTrue("样式层带版本标记与品牌色令牌",
            css.contains("GUSI_V1051_FULLPLAYER_BEGIN") && css.contains("GUSI_V1051_FULLPLAYER_END") &&
                css.contains("--g-brand: #1A73E8") && css.contains("--g-brand: #8AB4F8"))
        assertTrue("封套倾斜压在黑胶后，黑胶有沟槽/反光/中心圆标与轴孔",
            css.contains(".lf-sleeve {") && css.contains("rotate(-5.5deg)") &&
                css.contains("repeating-radial-gradient") && css.contains("conic-gradient(from 18deg") &&
                css.contains(".lf-disc-inner {") && css.contains(".lf-disc-hub {"))
        assertTrue("右上角皮肤胶囊带选中对勾，底部波形卡与乳白传输胶囊错落排布",
            css.contains(".lf-skins {") && css.contains(".lf-skin.on::after") &&
                css.contains(".lf-card {") && css.contains("--lf-wave: url(\"data:image/svg+xml") &&
                css.contains(".lf-btns {") && css.contains("align-items: flex-end; padding-right:"))
        assertTrue("减少动效时均衡器改为静态柱，不依赖动画",
            css.contains(".lf-dock-eq i { animation: none;") &&
                css.contains(".lf-disc-wrap:hover .lf-sleeve"))
        assertTrue("黑胶几何基线仍为 360",
            css.contains("width: min(360px, 68vh); height: min(360px, 68vh)"))
    }

    @Test
    fun fullPlayerPreviewContract() {
        assertTrue("存在 v1051 验收脚本", File("../../tools/preview-v1051.mjs").exists())
        val sw = root("ui/app/sw.js")
        assertTrue("缓存版本仍为 gusi-v31", sw.contains("gusi-v31"))
    }
}
