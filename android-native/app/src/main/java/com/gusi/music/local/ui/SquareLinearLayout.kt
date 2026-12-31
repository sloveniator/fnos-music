package com.gusi.music.local.ui

import android.content.Context
import android.util.AttributeSet
import android.widget.LinearLayout

/** 按实测宽度强制 1:1 的正方形卡片容器：两列网格在任意屏宽下都保持真正正方形。 */
class SquareLinearLayout @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0,
) : LinearLayout(context, attrs, defStyleAttr) {

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val width = MeasureSpec.getSize(widthMeasureSpec)
        super.onMeasure(
            MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
        )
        setMeasuredDimension(measuredWidth, measuredWidth)
    }
}
