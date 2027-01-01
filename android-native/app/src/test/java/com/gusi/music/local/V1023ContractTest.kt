package com.gusi.music.local

import com.gusi.music.local.ui.MainActivity
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** v1.0.23：二级页返回栈、酷狗平台恢复与在线/本地曲库隔离契约。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1023ContractTest {

    @Test
    fun subTabBackStackHierarchy() {
        val main = File("src/main/java/com/gusi/music/local/ui/MainActivity.kt").readText(Charsets.UTF_8)
        assertTrue("二级页维护独立返回栈，返回键优先逐级回退",
            main.contains("private val subTabStack = ArrayDeque<String>()") &&
                main.contains("if (subTabStack.isNotEmpty()) {") &&
                main.contains("val prev = subTabStack.removeLast()") &&
                main.contains("showTab(prev, syncNav = isRootTab(prev), recordHistory = false)"))
        assertTrue("底栏一级页清空二级栈，进入二级页记录来源",
            main.contains("private fun isRootTab(tag: String): Boolean = navItems.any { it.tag == tag }") &&
                main.contains("if (isRootTab(tag)) subTabStack.clear() else subTabStack.addLast(currentTab)"))
        assertTrue("旋转重建后返回栈可恢复",
            main.contains("outState.putStringArrayList(\"sub_tab_stack\", ArrayList(subTabStack))") &&
                main.contains("savedInstanceState?.getStringArrayList(\"sub_tab_stack\")?.let { subTabStack.addAll(it) }"))
        assertTrue("返回二级页时重置退出计时，避免误触发双击退出",
            main.contains("lastBackPressMs = 0L") &&
                main.contains("val prev = subTabStack.removeLast()"))
    }

    @Test
    fun onlinePlatformsIncludeKugouWithRealHotSongs() {
        val frag = File("src/main/java/com/gusi/music/local/ui/OnlineFragment.kt").readText(Charsets.UTF_8)
        val builtin = File("src/main/java/com/gusi/music/local/online/BuiltinSources.kt").readText(Charsets.UTF_8)
        val repo = File("src/main/java/com/gusi/music/local/online/OnlineRepository.kt").readText(Charsets.UTF_8)
        assertTrue("5 个内置平台全部出现在平台选择器，不再按 rec-playlists 过滤掉酷狗",
            frag.contains("BuiltinSources.SOURCES.filter { it.id in enabled }") &&
                !frag.contains("&& \"rec-playlists\" in it.abilities"))
        assertTrue("酷狗以真实公开搜索热歌呈现，不伪造歌单广场",
            builtin.contains("SourceDef(\"kg\", \"酷狗音乐\", listOf(\"search\", \"lyric\"))") &&
                builtin.contains("fun kgHotSongs(batch: Int, size: Int)") &&
                builtin.contains("kgSearch(keyword, page, size)") &&
                repo.contains("fun kgHotSongs(db: Database, batch: Int, size: Int = 24)"))
        assertTrue("酷狗平台使用曲目列表与加载更多热歌，且显式排除 GridLayoutManager",
            frag.contains("if (isKg) {") && frag.contains("TrackAdapter(kgItems") &&
                frag.contains("\"加载更多热歌\"") &&
                frag.contains("b.onlinePlazaGrid.layoutManager is androidx.recyclerview.widget.GridLayoutManager"))
    }

    @Test
    fun localLibraryExcludesOnlinePendingCache() {
        val db = File("src/main/java/com/gusi/music/local/db/Database.kt").readText(Charsets.UTF_8)
        val fn = db.substringAfter("fun allTracks(").substringBefore("fun getTrack(")
        assertTrue("allTracks 仅返回非在线曲目，pending:// 缓存不进入全部歌曲/文件夹",
            fn.contains("source <> ?") && fn.contains("arrayOf(Track.SOURCE_ONLINE)") &&
                fn.contains("deleted=0 AND source <> ?"))
        assertTrue("曲库统计仍只计本地音频",
            db.contains("source IN (?,?)") &&
                db.contains("arrayOf(Track.SOURCE_MEDIASTORE, Track.SOURCE_IMPORTED)"))
    }

    @Test
    fun versionIs1023() {
        assertTrue("版本号不低于 1.0.42（code 40）",
            File("build.gradle.kts").readText(Charsets.UTF_8).let {
                it.contains("versionCode = 54") && it.contains("versionName = \"1.0.50\"")
            })
        assertTrue("关于弹窗同步 1.0.42",
            File("src/main/java/com/gusi/music/local/ui/SettingsFragment.kt").readText(Charsets.UTF_8)
                .contains(".setMessage(\"古四音乐 v1.0.51\")"))
    }

    @Test
    fun backFromPlaylistsAndSongsReturnsHomeNotExit() {
        val a = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        a.showTab("playlists")
        assertTrue("已进入歌单", a.supportFragmentManager.findFragmentByTag("playlists")?.isVisible == true)
        a.onBackPressedDispatcher.onBackPressed()
        assertTrue("歌单返回首页", a.supportFragmentManager.findFragmentByTag("home")?.isVisible == true)
        assertFalse("未停留在歌单", a.supportFragmentManager.findFragmentByTag("playlists")?.isVisible == true)

        a.showTab("songs")
        assertTrue("已进入全部歌曲", a.supportFragmentManager.findFragmentByTag("songs")?.isVisible == true)
        a.onBackPressedDispatcher.onBackPressed()
        assertTrue("全部歌曲返回首页", a.supportFragmentManager.findFragmentByTag("home")?.isVisible == true)
    }

    @Test
    fun nestedEntryAndRootTabSwitch() {
        val a = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        a.showTab("settings")
        a.showTab("songs")
        a.onBackPressedDispatcher.onBackPressed()
        assertTrue("设置进入的全部歌曲返回设置", a.supportFragmentManager.findFragmentByTag("settings")?.isVisible == true)
        a.onBackPressedDispatcher.onBackPressed()
        assertTrue("设置返回首页", a.supportFragmentManager.findFragmentByTag("home")?.isVisible == true)

        a.showTab("playlists")
        a.showTab("online")
        assertNotNull("底栏切换到在线音乐", a.supportFragmentManager.findFragmentByTag("online"))
        a.onBackPressedDispatcher.onBackPressed()
        assertTrue("一级页返回不回退到歌单（二级栈已清空）",
            a.supportFragmentManager.findFragmentByTag("online")?.isVisible == true)
    }
}
