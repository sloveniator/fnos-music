package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.49 网页端布局契约：桌面端底部播放栏只铺右侧主区，左侧导航栏保持全高。 */
class V1047ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    @Test
    fun desktopPlayerStartsAfterSidebar() {
        val css = root("ui/app/assets/app.css")
        assertTrue("底栏左边界与侧栏宽度同源变量 --side-w",
            css.contains("--side-w: 238px") &&
                css.contains(":root { --side-w: var(--sidebar-w); }") &&
                css.contains("body.side-collapsed { --side-w: 72px; }"))
        assertTrue("桌面端底栏 left 绑定 --side-w 并随侧栏折叠过渡",
            css.contains(".player { left: var(--side-w); transition: left .22s"))
        assertTrue("折叠态侧栏宽度同样取自 --side-w",
            css.contains("body.side-collapsed .sidebar { width: var(--side-w);"))
        assertFalse("不再用缩短壳层高度的方式把底栏横贯到侧栏下方",
            css.contains("body.has-player .shell { height: calc(100% - var(--player-h)); }"))
    }

    @Test
    fun mainScrollAreaEndsAbovePlayer() {
        val css = root("ui/app/assets/app.css")
        assertTrue("侧栏有底栏时保持全高（仅底部内边距收窄），主区滚动区止于底栏上沿",
            css.contains("body.has-player .main { height: calc(100% - var(--player-h)); padding-bottom: var(--space-400, 32px); }"))
        assertTrue("侧栏底部内边距在桌面端不再为底栏让位",
            css.contains("body.has-player .sidebar { padding-bottom: var(--space-150, 12px); }"))
    }

    @Test
    fun cacheVersionAndPreviewContract() {
        val sw = root("ui/app/sw.js")
        assertTrue("Service Worker 缓存版本递增至 gusi-v36", sw.contains("gusi-v36"))
        assertTrue("存在 v1047 布局验收脚本", File("../../tools/preview-v1047.mjs").exists())
    }
}
