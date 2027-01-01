package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.66 网页 / v1.0.56 Android 第十一轮：LenoMusic 吸收批次一
 * （逐字歌词 + 清单文件导入打分确认；LenoMusic 为 Apache-2.0，口径独立实现）。
 */
class V1067ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun wordLyricServer() {
        val wl = root("server/src/online/word-lyric.ts")
        assertTrue("lrcx 标度/逐字标签/脏句校验/译文并行",
            wl.contains("kuwoScale") && wl.contains("parseWordTag") &&
                wl.contains("parseWordLyric") && wl.contains("enrichLyric") &&
                wl.contains("zeroLead") && wl.contains("Apache-2.0"))
        val kw = root("server/src/online/kw.ts")
        assertTrue("酷我歌词通道保留逐字标签", kw.contains("kwLyric") && kw.contains("songinfoandlrc"))
        val idx = root("server/src/online/index.ts")
        assertTrue("kw 注册 lyric + 接口补逐字",
            idx.contains("lyric: kwLyric") && idx.contains("enrichLyric"))
        val api = root("server/src/web/api.ts")
        assertTrue("本地歌词接口下发 wordLines", api.contains("wordLines: e.wordLines"))
    }

    @Test
    fun wordLyricWebAndAndroid() {
        val js = root("ui/app/assets/app.js")
        assertTrue("网页 wordLines 渲染+卡拉OK刷色+无逐字退回逐行",
            js.contains("wordLines") && js.contains("paintKaraoke") &&
                js.contains("parseLrc(d.lyric)"))
        val css = root("ui/app/assets/app.css")
        assertTrue("霓虹渐变填充+当前字高亮",
            css.contains("GUSI_V1067_R11") && css.contains("--wp") && css.contains(".w.cur"))
        val parser = main("java/com/gusi/music/local/library/LyricParser.kt")
        assertTrue("Android lrcx 解析+脏句校验",
            parser.contains("kuwoScale") && parser.contains("validateWords") && parser.contains("zeroLead"))
        val player = main("java/com/gusi/music/local/ui/PlayerActivity.kt")
        assertTrue("Android 逐字 Spannable 刷色",
            player.contains("ForegroundColorSpan") && player.contains("lyricPositionMs"))
        val bs = main("java/com/gusi/music/local/online/BuiltinSources.kt")
        assertTrue("Android 酷我歌词通道", bs.contains("kwLyric") && bs.contains("songinfoandlrc"))
    }

    @Test
    fun listImportScoring() {
        val li = root("server/src/online/list-import.ts")
        assertTrue("CSV/M3U/TXT 解析+打分分档口径",
            li.contains("parseCsvList") && li.contains("parseM3uList") && li.contains("parseTxtList") &&
                li.contains("matchScore") && li.contains("matchTier") &&
                li.contains("coreTitle") && li.contains("versionTags") && li.contains("artistTokens"))
        val api = root("server/src/web/api.ts")
        assertTrue("导入打分接口全源搜索+高置信自动勾",
            api.contains("/web/api/online/import-list") && api.contains("onlineSearchAll") &&
                api.contains("autoPick"))
        val js = root("ui/app/assets/app.js")
        assertTrue("前端确认界面与现有导入并列（勾选/改选/建歌单/下载队列）",
            js.contains("paintListImport") && js.contains("paintSpotifyImport(area)") &&
                js.contains("清单文件导入") && js.contains("li-badge") &&
                js.contains("建为我的歌单") && js.contains("加入下载队列"))
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v43", root("ui/app/sw.js").contains("gusi-v43"))
        assertTrue("网页 v1.0.66", root("ui/app/assets/app.js").contains("网页 v1.0.66"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 57") && gradle.contains("versionName = \"1.0.56\""))
    }
}
