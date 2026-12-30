package com.gusi.music.local

import com.gusi.music.local.online.FmEngine
import com.gusi.music.local.online.LyricHelper
import com.gusi.music.local.online.OnlineLyric
import com.gusi.music.local.online.OnlineMerge
import com.gusi.music.local.online.OnlineSong
import com.gusi.music.local.online.SourceUpdater
import com.gusi.music.local.ui.Fullscreen
import com.gusi.music.local.webdav.WebDavClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 全屏、WebDAV 刮削、数据源版本与在线合并 / FM 配方的纯逻辑单测。 */
class CapabilityTest {

    @Test
    fun fullscreenPadsCutoutAndGestureButNotTopStatus() {
        val p = Fullscreen.paddingFor(barsBottom = 48, imeBottom = 0, cutoutLeft = 20, cutoutTop = 36, cutoutRight = 0, cutoutBottom = 0)
        assertEquals(20, p.left)
        assertEquals(36, p.top)
        assertEquals(0, p.right)
        assertEquals(48, p.bottom)
        val keyboard = Fullscreen.paddingFor(48, 720, 0, 0, 0, 0)
        assertEquals(720, keyboard.bottom)
        assertEquals(0, keyboard.top)
    }

    @Test
    fun webdavPropfindXmlParsesDirsFilesAndSizes() {
        val xml = """
        <?xml version="1.0"?>
        <D:multistatus xmlns:D="DAV:">
          <D:response>
            <D:href>/dav/Music/</D:href>
            <D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop></D:propstat>
          </D:response>
          <D:response>
            <D:href>/dav/Music/%E6%99%B4%E5%A4%A9.mp3</D:href>
            <D:propstat><D:prop><D:getcontentlength>123456</D:getcontentlength><D:displayname>晴天.mp3</D:displayname></D:prop></D:propstat>
          </D:response>
          <D:response>
            <D:href>/dav/Music/%E6%99%B4%E5%A4%A9.lrc</D:href>
            <D:propstat><D:prop><D:getcontentlength>512</D:getcontentlength></D:prop></D:propstat>
          </D:response>
        </D:multistatus>
        """.trimIndent()
        val entries = WebDavClient.parseMultistatus(xml, "dav")
        assertEquals(3, entries.size) // 1 个目录 + 2 个文件，递归刮削需要目录条目
        assertTrue(entries[0].isDir)
        assertEquals("Music", entries[0].name)
        val files = entries.filter { !it.isDir }
        assertEquals(2, files.size)
        assertEquals("晴天.mp3", files[0].name)
        assertEquals(123456L, files[0].sizeBytes)
        assertTrue(WebDavClient.isAudio(files[0].name))
        assertTrue(WebDavClient.isLrc(files[1].name))
        assertEquals("https://dav.example/dav/Music/%E6%99%B4%E5%A4%A9.mp3",
            WebDavClient.urlOf("https://dav.example/dav", "Music/晴天.mp3"))
    }

    @Test
    fun sourceVersionAndManifestParsing() {
        assertTrue(OnlineMerge.compareVersion("1.2.3", "1.2.2") > 0)
        assertTrue(OnlineMerge.compareVersion("v2.0", "1.9.9") > 0)
        assertEquals(0, OnlineMerge.compareVersion("1.0.0", "1.0"))
        val meta = OnlineMerge.parseScriptMeta("/** @name 测试源\n * @version 3.1.4\n */")
        assertEquals("测试源", meta["name"])
        assertEquals("3.1.4", meta["version"])
        val flat = "{\"files\":[{\"name\":\"/sixyin/latest.js\"},{\"name\":\"/huibq/1.2.js\"},{\"name\":\"/README.md\"}]}"
        // v1.0.13 起同时支持 latest.js 与版本文件（对齐网页端 pickLatestFile）
        assertEquals(listOf("huibq", "sixyin"), SourceUpdater.parseManifestDirs(flat))
        val tree = "{\"tree\":[{\"path\":\"pdone/latest.js\"},{\"path\":\"pdone/1.0.js\"}]}"
        assertEquals(listOf("pdone"), SourceUpdater.parseManifestDirs(tree))
        assertEquals("pdone/1.0.js", SourceUpdater.pickScriptPath(SourceUpdater.parseManifestFiles(tree)["pdone"]!!))
        assertEquals(4, SourceUpdater.scriptUrls("sixyin/latest.js").size)
    }

    @Test
    fun onlineSearchDedupeAndLyricsTranslationMerge() {
        // 与服务端 mergeKey 一致：歌名保留括号附注，歌手侧去括号附注
        val a = OnlineSong("kw", "1", "晴天", "周杰伦")
        val b = OnlineSong("wy", "2", "晴天(原唱)", "周杰伦")
        val c = OnlineSong("wy", "3", "稻香", "周杰伦")
        val d = OnlineSong("mg", "4", "晴天", "周杰伦(原唱)")
        assertEquals(a.mergeKey, d.mergeKey)
        assertEquals(listOf("1", "2", "3"), OnlineMerge.dedupeSongs(listOf(a, b, c, d)).map { it.id })
        val merged = OnlineLyric("[00:01.00]故事的小黄花\n[00:02.00]从出生那年就飘着",
            "[00:01.00]The little yellow flower\n[00:02.00]Since the year of birth").merged()
        assertEquals(4, LyricHelper.parse(merged).size)
        assertEquals("The little yellow flower", LyricHelper.parse(merged)[1].second)
    }

    @Test
    fun fmChannelsAndSlowMotionRate() {
        assertTrue(FmEngine.FALLBACK_CHANNELS.size >= 45)
        val slow = FmEngine.Channel("scene_mode_slow_motion", "沉浸0.8x")
        assertEquals(0.8f, FmEngine.RECIPES[slow.key]!!.rate, 0.001f)
        assertTrue(FmEngine.keywordsFor(slow).any { it.contains("慢歌") })
        assertTrue(FmEngine.isFmTab("fresh"))
        assertFalse(FmEngine.isFmTab("scene_mode_emo"))
    }
}
