package com.gusi.music.local

import com.gusi.music.local.online.BuiltinSources
import com.gusi.music.local.online.FmEngine
import com.gusi.music.local.online.Http
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 在线数据源与 FM 音源契约：防止再次出现跨源伪造歌单或汽水判活静默失效。 */
class OnlineSourceContractTest {

    @Test
    fun playlistDetailCapabilityMatchesRealBuiltinSupport() {
        for (id in listOf("kw", "wy", "mg", "soda")) {
            assertTrue("$id 应支持歌单详情", BuiltinSources.supportsDetail(id, "playlist"))
        }
        assertTrue("咪咕 needSimple=01 专辑详情可用", BuiltinSources.supportsDetail("mg", "album"))
        for (id in listOf("kw", "wy", "soda")) {
            assertFalse("$id 不应声称支持专辑详情", BuiltinSources.supportsDetail(id, "album"))
        }
        assertFalse("酷狗无公开歌单详情", BuiltinSources.supportsDetail("kg", "playlist"))
        assertFalse("歌手类型不支持详情", BuiltinSources.supportsDetail("wy", "artist"))
        assertFalse("未知源不支持详情", BuiltinSources.supportsDetail("unknown", "playlist"))
    }

    @Test
    fun kuGouNeverFabricatesPlaylistsFromOtherSources() {
        assertTrue(BuiltinSources.recPlaylists("kg", 8).isEmpty())
    }

    @Test
    fun fmForcedSourcePreferenceNeverSilentlyFallsBack() {
        val origin = FmEngine.sourcePreference
        try {
            FmEngine.sourcePreference = "soda"
            assertEquals(listOf("soda"), FmEngine.preferredSources())
            assertEquals("汽水音乐（强制）", FmEngine.sourceLabel())
            FmEngine.sourcePreference = "kw"
            assertEquals(listOf("kw"), FmEngine.preferredSources())
            assertEquals("酷我音乐", FmEngine.sourceLabel())
        } finally {
            FmEngine.sourcePreference = origin
        }
    }

    @Test
    fun wyCreatorNeverLeaksRawJson() {
        assertEquals("多餘_xnUn", BuiltinSources.wyCreator(JSONObject("{\"creator\":{\"nickname\":\"多餘_xnUn\"}}")))
        assertEquals("多餘_xnUn", BuiltinSources.wyCreator(JSONObject("{\"creator\":\"{\\\"nickname\\\":\\\"多餘_xnUn\\\"}\"}")))
        assertEquals("别名", BuiltinSources.wyCreator(JSONObject("{\"alias\":[\"别名\"]}")))
        assertEquals("", BuiltinSources.wyCreator(JSONObject("{}")))
    }

    @Test
    fun formPostBodyKeepsDeclaredContentType() {
        val form = Http.bodyMediaType(mapOf("Content-Type" to "application/x-www-form-urlencoded"), "application/json; charset=utf-8")
        assertEquals("application/x-www-form-urlencoded", form.toString())
        val xml = Http.bodyMediaType(mapOf("content-type" to "application/xml; charset=utf-8"), "application/json; charset=utf-8")
        assertEquals("application/xml; charset=utf-8", xml.toString())
        val fallback = Http.bodyMediaType(emptyMap(), "application/json; charset=utf-8")
        assertEquals("application/json; charset=utf-8", fallback.toString())
    }

    @Test
    fun sourceNamesAreStable() {
        assertEquals("汽水音乐", BuiltinSources.sourceName("soda"))
        assertEquals("网易云音乐", BuiltinSources.sourceName("wy"))
        assertEquals("酷我音乐", BuiltinSources.sourceName("kw"))
    }
}
