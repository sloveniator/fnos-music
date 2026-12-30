package com.gusi.music.local

import com.gusi.music.local.online.FmEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** FM 频道顺序回归：熟悉模式、新鲜模式、推荐频道必须固定置顶。 */
class FmOrderTest {

    @Test
    fun coreModesAreTopThreeInExpectedOrder() {
        assertEquals(listOf("熟悉模式", "新鲜模式", "推荐频道"), FmEngine.FM_TABS.map { it.name })
        assertEquals(listOf("familiar", "fresh", "fm"), FmEngine.FM_TABS.map { it.key })
        assertTrue(FmEngine.FM_TABS.all { FmEngine.isFmTab(it.key) })
        assertTrue(FmEngine.FALLBACK_CHANNELS.none { FmEngine.isFmTab(it.key) })
    }
}
