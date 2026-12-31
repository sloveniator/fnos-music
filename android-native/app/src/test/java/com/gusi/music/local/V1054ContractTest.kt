package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.54 网页端契约：迷你播放器与全屏播放统一视觉 + 触控按钮三态（默认/按下/禁用/选中）。 */
class V1054ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    @Test
    fun playerUnifyContract() {
        val css = root("ui/app/assets/app.css")
        assertTrue("样式层带 v1054 版本标记",
            css.contains("GUSI_V1054_PLAYER_UNIFY_BEGIN") && css.contains("GUSI_V1054_PLAYER_UNIFY_END"))
        assertTrue("底栏与全屏非播放键统一为淡玻璃圆底 + 清晰图标",
            css.contains("#player .ctrls .icon-btn:not(.play),") &&
                css.contains(".lf-btns .icon-btn:not(.play) {") &&
                css.contains("color: var(--text);") &&
                css.contains("backdrop-filter: blur(6px)"))
        assertTrue("补齐按钮三态：按下(:active) / 禁用(:disabled) / 选中(.on)",
            css.contains(".icon-btn:not(.play):active {") &&
                css.contains(".icon-btn:disabled {") &&
                css.contains("cursor: not-allowed;") &&
                css.contains(".lf-btns .icon-btn.on,"))
        assertTrue("播放键补禁用态（品牌实心 + 不可点）",
            css.contains("#player .icon-btn.play:disabled,") &&
                css.contains(".lf-btns .icon-btn.play:disabled {"))
        assertTrue("进度条槽/填充/播放头统一令牌（底栏与全屏共用）",
            css.contains(".seek,\n#lf-seek {") &&
                css.contains(".seek-fill,\n#lf-seek-fill {"))
        assertTrue("存在 v1054 验收脚本", File("../../tools/preview-v1054.mjs").exists())
    }
}
