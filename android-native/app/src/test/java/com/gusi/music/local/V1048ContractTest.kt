package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.50 网页端快捷键展示契约：由分组大卡片压缩为 1~2 行键帽速查条。 */
class V1048ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    @Test
    fun shortcutBarReplacesGroupCards() {
        val js = root("ui/app/assets/app.js")
        assertTrue("快捷键数据收敛为 12 项平铺速查条并共用渲染函数",
            js.contains("SHORTCUT_HINTS") && js.contains("function renderShortcutBar") &&
                js.contains("kb-line") && js.contains("kb-hint-t"))
        assertFalse("不再保留分组大卡片数据与渲染", js.contains("SHORTCUT_GROUPS") || js.contains("renderShortcutGroups"))
        assertTrue("设置页与 ? 弹层都渲染速查条", js.contains("kbSec.appendChild(renderShortcutBar())") &&
            js.contains("groups.appendChild(renderShortcutBar())"))
        assertTrue("键帽按压高亮只作用于速查条", js.contains("querySelectorAll('.kb-line .keycap[data-codes]')"))
    }

    @Test
    fun compactPanelStylesAndModal() {
        val js = root("ui/app/assets/app.js")
        val css = root("ui/app/assets/app.css")
        assertTrue("新增 GUSI_V1048 紧凑速查条样式",
            css.contains("GUSI_V1048_BEGIN") && css.contains(".kb-line { display: flex; flex-wrap: wrap") &&
                css.contains(".kb-hint { display: inline-flex"))
        assertTrue("? 弹层收窄为 660px 上限", css.contains(".modal-card.kb-card { width: min(660px, 94vw); max-width: 660px;"))
        assertFalse("弹层去掉副标题与页脚结构", js.contains("kb-card-sub") || js.contains("kb-card-foot"))
        assertTrue("存在 v1048 验收脚本", File("../../tools/preview-v1048.mjs").exists())
    }

    @Test
    fun cacheVersionBumped() {
        val sw = root("ui/app/sw.js")
        assertTrue("Service Worker 缓存版本递增至 gusi-v37", sw.contains("gusi-v37"))
    }
}
