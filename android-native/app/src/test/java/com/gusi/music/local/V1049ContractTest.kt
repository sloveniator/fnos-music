package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.50 网页端契约：底栏歌词/音量按钮一致化、FM 三模式大卡重排、全屏转盘封面与恒转。 */
class V1049ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    @Test
    fun playerRightButtonsAndIconsContract() {
        val index = root("ui/app/index.html")
        val css = root("ui/app/assets/app.css")
        assertTrue("底栏歌词图标重绘为统一栅格的歌词+音符图标",
            index.contains("M4 6h16") && index.contains("M18.6 19.8V12.2") &&
                !index.contains("M15 15.5v-4.8"))
        assertTrue("音量喇叭图标为三路径双声波并在底栏/全屏两处一致",
            index.split("M18 5.6a9.4 9.4 0 0 1 0 12.8").size == 3)
        assertTrue("底栏右侧按钮尺寸与中间控制区对齐，喇叭图标放大",
            css.contains("GUSI_V1049_BEGIN") &&
                css.contains("#player .right .icon-btn { width: 44px; height: 44px; }") &&
                css.contains("#player #vol-ico svg { width: 24px; height: 24px; }"))
    }

    @Test
    fun fmFeaturedCardsContract() {
        val js = root("ui/app/assets/app.js")
        val css = root("ui/app/assets/app.css")
        assertTrue("FM 三个模式频道放大置顶并重排为两段网格",
            js.contains("FM_FEATURED_KEYS = ['fresh', 'fm', 'familiar']") &&
                js.contains("fm-feature-grid") && js.contains("fm-feat") &&
                js.contains("v.insertBefore(featGrid, grid)"))
        assertTrue("大卡 220×124 / 场景卡保持 144×96 原网格",
            css.contains(".fm-feature-grid") && css.contains(".fm-card.fm-feat") &&
                css.contains("height: 124px") && css.contains("grid-template-columns: repeat(3, minmax(0, 220px))"))
    }

    @Test
    fun fullscreenDiscCoverAndRotationContract() {
        val css = root("ui/app/assets/app.css")
        val js = root("ui/app/assets/app.js")
        assertTrue("全屏转盘封面铺满圆盘（内层 inset:0）且不再使用 CSS 动画旋转",
            css.contains(".lf-disc-inner { position: absolute; inset: 0; width: 100%; height: 100%;") &&
                css.contains("animation: none;") && !css.contains("@keyframes lf-spin") &&
                !css.contains(".lf-disc { animation-duration: 60s; }"))
        assertTrue("转盘旋转由 JS requestAnimationFrame 驱动，不受减少动效影响",
            js.contains("DISC_SPEED = 360 / 22") && js.contains("requestAnimationFrame(discFrame)") &&
                js.contains("function syncDiscSpin") && js.contains("window.__discSpin") &&
                js.contains("syncDiscSpin(playing)"))
    }

    @Test
    fun cacheVersionAndPreviewContract() {
        val sw = root("ui/app/sw.js")
        assertTrue("Service Worker 缓存版本递增至 gusi-v40", sw.contains("gusi-v40"))
        assertTrue("存在 v1049 验收脚本", File("../../tools/preview-v1049.mjs").exists())
    }
}
