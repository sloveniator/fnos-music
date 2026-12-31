package com.gusi.music.local.ui

import android.view.View
import android.widget.ImageView

/**
 * 顶部区域折叠面板：低频/辅助内容默认收起，一次点击展开，箭头指示状态。
 * 只切换可见性与箭头方向，不改动任何业务数据与回调。
 */
object Collapsible {

    fun attach(header: View, content: View, arrow: ImageView, expanded: Boolean = false) {
        apply(content, arrow, expanded)
        Motion.pressable(header)
        header.setOnClickListener { apply(content, arrow, !isExpanded(content), animate = true) }
    }

    fun isExpanded(content: View): Boolean = content.visibility == View.VISIBLE

    private fun apply(content: View, arrow: ImageView, expanded: Boolean, animate: Boolean = false) {
        content.visibility = if (expanded) View.VISIBLE else View.GONE
        if (animate && Motion.enabled(content.context)) {
            arrow.animate().cancel()
            arrow.animate().rotation(if (expanded) 90f else 0f)
                .setInterpolator(Motion.easeOut).setDuration(Motion.POP_MS).start()
            if (expanded) Motion.sheetEnter(content, offsetY = 6f)
        } else {
            arrow.rotation = if (expanded) 90f else 0f
        }
    }
}
