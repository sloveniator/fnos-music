package com.gusi.music.local

import com.gusi.music.local.online.BuiltinSources
import com.gusi.music.local.online.OnlineCollection
import com.gusi.music.local.online.LyricHelper
import com.gusi.music.local.online.OnlineSong
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 四平台升级契约：文本清洗、封面升级、歌词转换、交错广场、业务码校验。 */
class PlatformUpgradeContractTest {

    @Test
    fun cleanTextDecodesEntitiesAndStripsPrivateUseAndCdata() {
        assertEquals("Baby Don't Hurt Me", BuiltinSources.cleanText("Baby&nbsp;Don&apos;t&nbsp;Hurt&nbsp;Me"))
        assertEquals("A & B \"C\"", BuiltinSources.cleanText("A &amp; B &quot;C&quot;"))
        assertEquals("热歌", BuiltinSources.cleanText("&#x70ED;&#x6B4C;"))
        assertEquals("2026抖音爆火🔥最新热歌", BuiltinSources.cleanText("2026抖音爆火]]>&#x1f525;<![CDATA[最新热歌"))
        assertEquals("第一天", BuiltinSources.cleanText("第一天\uE081"))
    }

    @Test
    fun kwCoverUpgradesThumbnailSuffixTo500() {
        assertEquals("http://img1.kuwo.cn/star/userpl2015/29/22/x_500.jpg",
            BuiltinSources.kwUpgradePic("http://img1.kuwo.cn/star/userpl2015/29/22/x_150.jpg"))
        assertEquals("http://img1.kuwo.cn/star/userpl2015/29/22/x_500.jpg",
            BuiltinSources.kwUpgradePic("http://img1.kuwo.cn/star/userpl2015/29/22/x_240.jpg"))
        assertEquals("http://img1.kuwo.cn/star/userpl2015/29/22/x.png",
            BuiltinSources.kwUpgradePic("http://img1.kuwo.cn/star/userpl2015/29/22/x.png"))
    }

    @Test
    fun sodaWordLevelLyricConvertsToStandardLrc() {
        val raw = "[12120,5590]<0,310,0>让<360,310,0>爱<720,310,0>成<1120,300,0>为你\n[0,2000]<0,1000,0>前奏"
        assertEquals("[00:12.12]让爱成为你\n[00:00.00]前奏", BuiltinSources.sodaToLrc(raw))
        assertTrue(BuiltinSources.sodaToLrc(raw).lines().all { LyricHelper.timeOf(it) != null })
    }

    @Test
    fun interleaveAndDedupeKeepTagDiversityAndStableOrder() {
        val groups = listOf(
            listOf("a1", "a2"),
            listOf("b1", "b2"),
            listOf("c1"),
        )
        assertEquals(listOf("a1", "b1", "c1", "a2", "b2"), BuiltinSources.interleave(groups))
        val items = listOf("a1", "a1", "b1", "c1").map { OnlineCollection("kw", "playlist", it, it) }
        assertEquals(listOf("a1", "b1", "c1"), BuiltinSources.dedupeCollections(items, 8).map { it.id })
        assertEquals(listOf("a1", "b1"), BuiltinSources.dedupeCollections(items, 2).map { it.id })
    }

    @Test
    fun mgBusinessCodeIsCheckedInsteadOfSilentlyTreatedAsEmpty() {
        assertEquals("000000", BuiltinSources.mgCheckCode(JSONObject("{\"code\":\"000000\"}")).optString("code"))
        val err = runCatching { BuiltinSources.mgCheckCode(JSONObject("{\"code\":\"299996\",\"info\":\"路由请求不支持\"}")) }.exceptionOrNull()
        assertTrue(err?.message?.contains("路由请求不支持") == true)
    }

    @Test
    fun sameSongMergeKeyMatchesAcrossPlatforms() {
        val kw = OnlineSong("kw", "MUSIC_228741121", "暖暖 (香皂泡DJ版)", "香皂泡")
        val wy = OnlineSong("wy", "2735941323", "暖暖", "香皂泡")
        assertEquals(OnlineSong.normalize("暖暖") + "|" + OnlineSong.normalize("香皂泡", true), wy.mergeKey)
        assertFalse(kw.mergeKey == wy.mergeKey)
        assertTrue(OnlineSong.normalize("暖暖 (香皂泡DJ版)", true) == OnlineSong.normalize("暖暖", true))
    }

    @Test
    fun sodaShareRouterDataExtractsBalancedJsonWithBracesInStrings() {
        val payload = "{\"loaderData\":{\"album_page\":{\"trackList\":[{\"name\":\"a{b}c\"}]}}}"
        val html = "<html><script>window._ROUTER_DATA = $payload; function run(){}</script></html>"
        val j = BuiltinSources.sodaShareRouterData(html)
        assertEquals("a{b}c", j?.optJSONObject("loaderData")?.optJSONObject("album_page")
            ?.optJSONArray("trackList")?.optJSONObject(0)?.optString("name"))
        assertEquals(null, BuiltinSources.sodaShareRouterData("<html>no router data</html>"))
    }

    @Test
    fun sodaSugIdsExtractsDistinctIdsByContentType() {
        val sug = JSONObject("""{"sugs":[
            {"content_type":"track","entity":{"track":{"id":"7701575217050601481"}}},
            {"content_type":"track","entity":{"track":{"id":"7701575217050601481"}}},
            {"content_type":"album","entity":{"album":{"id":"7662311842209073198"}}},
            {"content_type":"playlist","entity":{"playlist":{"id":"7618519056723099657"}}},
            {"content_type":"artist","entity":{"artist":{"id":"not-a-number"}}}
        ]}""")
        assertEquals(listOf("7701575217050601481"), BuiltinSources.sodaSugIds(sug, "track"))
        assertEquals(listOf("7662311842209073198"), BuiltinSources.sodaSugIds(sug, "album"))
        assertEquals(listOf("7618519056723099657"), BuiltinSources.sodaSugIds(sug, "playlist"))
        assertEquals(emptyList<String>(), BuiltinSources.sodaSugIds(sug, "artist"))
    }
}
