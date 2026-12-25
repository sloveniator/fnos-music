package com.gusi.music.local.ui

import android.content.Context
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView

/**
 * 响应式列表列数：按窗口实际最小宽度（兼容分屏与折叠屏）在手机单列、
 * 7 英寸平板双列、10 英寸平板三列之间切换，避免超宽拉伸或过度拥挤。
 */
object Responsive {
    fun columnsFor(screenWidthDp: Int, smallestScreenWidthDp: Int): Int {
        val width = minOf(screenWidthDp, smallestScreenWidthDp)
        return when {
            width >= 840 -> 3
            width >= 600 -> 2
            else -> 1
        }
    }
}

fun RecyclerView.setResponsiveColumns(context: Context, maxColumns: Int = 3) {
    val cfg = context.resources.configuration
    val columns = minOf(maxColumns, Responsive.columnsFor(cfg.screenWidthDp, cfg.smallestScreenWidthDp))
    layoutManager = if (columns > 1) GridLayoutManager(context, columns) else LinearLayoutManager(context)
}
