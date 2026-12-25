package com.gusi.music.local

import com.gusi.music.local.library.LyricParser
import org.junit.Assert.assertEquals
import org.junit.Test

class LyricParserTest {

    @Test
    fun parsesMultipleTimestampsAndMetadata() {
        val lrc = """
            [ti:晴天]
            [ar:周杰伦]
            [00:00.50]前奏
            [00:12.25][00:48.10]故事的小黄花
            [01:05]从出生那年就飘着
        """.trimIndent()
        val lines = LyricParser.parse(lrc)
        assertEquals(4, lines.size)
        assertEquals(500L, lines[0].timeMs)
        assertEquals("前奏", lines[0].text)
        assertEquals(12250L, lines[1].timeMs)
        assertEquals("故事的小黄花", lines[1].text)
        assertEquals(48100L, lines[2].timeMs)
        assertEquals(65000L, lines[3].timeMs)
    }

    @Test
    fun binarySearchLocatesCurrentLine() {
        val lines = LyricParser.parse("[00:01.00]A\n[00:05.00]B\n[00:10.00]C")
        assertEquals(-1, LyricParser.indexAt(lines, 0))
        assertEquals(0, LyricParser.indexAt(lines, 1000))
        assertEquals(0, LyricParser.indexAt(lines, 4999))
        assertEquals(1, LyricParser.indexAt(lines, 5000))
        assertEquals(2, LyricParser.indexAt(lines, 60000))
        assertEquals(-1, LyricParser.indexAt(emptyList(), 1000))
    }

    @Test
    fun ignoresMalformedLines() {
        val lines = LyricParser.parse("plain text\n[xx:yy]bad\n[00:03]ok")
        assertEquals(1, lines.size)
        assertEquals("ok", lines[0].text)
    }
}
