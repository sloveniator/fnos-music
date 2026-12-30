package com.gusi.music.local

import com.gusi.music.local.online.BuiltinSources
import org.junit.Assert.assertEquals
import org.junit.Test

class BuiltinSourcesTest {

    @Test
    fun kwParseJsonConvertsSingleQuotedKeysAndValues() {
        val raw = "prefix{'code':200,'abslist':[{'NAME':'晴天', 'ARTIST':'周杰伦', 'ALBUM':'叶惠美'}],'TOTAL':1}"
        val json = BuiltinSources.kwParseJson(raw)
        assertEquals(200, json.optInt("code"))
        assertEquals(1, json.optInt("TOTAL"))
        val first = json.optJSONArray("abslist")!!.optJSONObject(0)!!
        assertEquals("晴天", first.optString("NAME"))
        assertEquals("周杰伦", first.optString("ARTIST"))
        assertEquals("叶惠美", first.optString("ALBUM"))
    }

    @Test
    fun kwParseJsonKeepsStandardDoubleQuotedJson() {
        val json = BuiltinSources.kwParseJson("""{"NAME":"晴天","ARTIST":"周杰伦"}""")
        assertEquals("晴天", json.optString("NAME"))
        assertEquals("周杰伦", json.optString("ARTIST"))
    }
}
