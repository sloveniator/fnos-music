package com.gusi.music.local

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.36：收藏按钮绘制统一、歌单轻触播放、下载管理器与下载歌曲职责分离。 */
class V1032ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun favoriteIconsShareStrokeWidthViewportAndTwoStates() {
        val off = read("res/drawable/ic_favorite_off.xml")
        val on = read("res/drawable/ic_favorite_on.xml")
        for (xml in listOf(off, on)) {
            assertTrue("收藏图标需 24dp viewport", xml.contains("android:width=\"24dp\"") && xml.contains("android:viewportWidth=\"24\""))
            assertTrue("收藏图标需 1.9dp 描边", xml.contains("android:strokeWidth=\"1.9\""))
            assertTrue("描边需圆角连接", xml.contains("strokeLineCap=\"round\"") && xml.contains("strokeLineJoin=\"round\""))
            assertTrue("描边与填充由 tint 着色", xml.contains("strokeColor=\"#FFFFFFFF\""))
        }
        assertTrue("未收藏为空心", off.contains("fillColor=\"@android:color/transparent\""))
        assertTrue("已收藏为实心", on.contains("fillColor=\"#FFFFFFFF\""))
        assertEquals("双态共用同一心形路径",
            Regex("android:pathData=\"([^\"]+)\"").find(off)?.groupValues?.get(1),
            Regex("android:pathData=\"([^\"]+)\"").find(on)?.groupValues?.get(1))
    }

    @Test
    fun playerAndMiniUseUnifiedFavoriteIconAndSemanticTint() {
        for (p in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml", "res/layout/view_mini_player.xml")) {
            val xml = read(p)
            assertFalse("$p 不得再用系统星形", xml.contains("btn_star_big_"))
            assertTrue("$p 需使用收藏空心图标", xml.contains("@drawable/ic_favorite_off"))
            assertTrue("$p 需使用语义色 tint", xml.contains("android:tint=\"@color/text_main\""))
        }
        val player = read("java/com/gusi/music/local/ui/PlayerActivity.kt")
        val main = read("java/com/gusi/music/local/ui/MainActivity.kt")
        for (src in listOf(player, main)) {
            assertTrue("需按收藏态切换双态图标", src.contains("ic_favorite_on") && src.contains("ic_favorite_off"))
            assertTrue("需按收藏态切换语义色", src.contains("Skin.resolve(") && src.contains("R.color.accent"))
            assertTrue("需保留原收藏切换功能", src.contains("toggleFavorite") || src.contains("setPreference("))
        }
        val favPortrait = Regex("android:id=\"@\\+id/player_fav\"[\\s\\S]*?/>").find(read("res/layout/activity_player.xml"))?.groupValues?.get(0).orEmpty()
        val favLand = Regex("android:id=\"@\\+id/player_fav\"[\\s\\S]*?/>").find(read("res/layout-land/activity_player.xml"))?.groupValues?.get(0).orEmpty()
        assertTrue("竖屏收藏按钮需与控制键同高", favPortrait.contains("android:layout_height=\"@dimen/player_control_big\""))
        assertTrue("横屏收藏按钮需与控制键同高", favLand.contains("android:layout_height=\"@dimen/player_control\""))
        assertTrue("收藏按钮与不喜欢按钮同尺寸紧邻",
            favPortrait.contains("android:layout_width=\"@dimen/player_control_big\"") &&
                favLand.contains("android:layout_width=\"@dimen/player_control\""))
    }

    @Test
    fun topRightButtonIsDownloadManagerAndSeparateSongDownloadButtonExists() {
        for (p in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = read(p)
            assertTrue("$p 右上角需管理器图标", xml.contains("@drawable/ic_download_manager"))
            assertTrue("$p 右上角需「下载管理器」描述", xml.contains("android:contentDescription=\"下载管理器\""))
            assertTrue("$p 需独立单曲下载按钮", xml.contains("android:id=\"@+id/player_download_song\"") && xml.contains("android:contentDescription=\"下载当前歌曲\""))
            assertTrue("下载歌曲按钮需单曲下载图标", xml.contains("@drawable/ic_player_download"))
            val managerBtn = Regex("android:id=\"@\\+id/player_download\"[\\s\\S]*?/>").find(xml)?.groupValues?.get(0).orEmpty()
            assertFalse("两入口不得复用同一图标", managerBtn.contains("@drawable/ic_player_download"))
        }
        val mgr = read("res/drawable/ic_download_manager.xml")
        val song = read("res/drawable/ic_player_download.xml")
        assertTrue("管理器图标需列表笔画", mgr.contains("M4,5h16M4,10h16"))
        assertTrue("单曲下载图标需向下箭头与底托", song.contains("M12,3v12") && song.contains("M4,19h16"))
        assertFalse("管理器图标不得与单曲下载图标相同", mgr == song)
    }

    @Test
    fun playerBindsManagerEntryAndSongDownloadSeparately() {
        val src = read("java/com/gusi/music/local/ui/PlayerActivity.kt")
        val topRight = Regex("b\\.playerDownload\\.setOnClickListener \\{([^\\n]+)\\}").find(src)?.groupValues?.get(1).orEmpty()
        val song = Regex("b\\.playerDownloadSong\\.setOnClickListener \\{([^\\n]+)\\}").find(src)?.groupValues?.get(1).orEmpty()
        assertTrue("右上角需进入下载管理器", topRight.contains("DownloadManagerActivity"))
        assertFalse("右上角不得触发单曲下载", topRight.contains("downloadCurrent"))
        assertTrue("独立按钮需下载当前歌曲", song.contains("downloadCurrent()"))
        assertTrue("下载管理器需注册 Manifest", read("AndroidManifest.xml").contains(".ui.DownloadManagerActivity"))
        assertTrue("下载管理器需应用皮肤", read("java/com/gusi/music/local/ui/DownloadManagerActivity.kt").contains("Skin.apply(this)"))
        assertTrue("下载任务需登记供管理器展示", read("java/com/gusi/music/local/library/Downloader.kt").contains("DownloadTasks.start"))
    }

    @Test
    fun songRowForwardsTapFromLongClickableChildrenToWholeRow() {
        val adapter = read("java/com/gusi/music/local/ui/TrackAdapter.kt")
        assertTrue("子 View 长按菜单保留", adapter.contains("b.root.setOnLongClickListener { showMenu() }"))
        assertTrue("轻触必须显式转发到整行", adapter.contains("b.root.performClick()"))
        assertTrue("转发覆盖封面/歌名/副标题/时长",
            listOf("b.songCover", "b.songTitle", "b.songSub", "b.songDur").all {
                adapter.contains("$it.setOnClickListener { b.root.performClick() }")
            })
        assertTrue("整行轻触调用 onItemClick", adapter.contains("if (selectMode) selectionHost?.onToggleSelect(t.id) else onItemClick(position)"))
    }

    @Test
    fun songListAlwaysResetsSelectionSoTapPlaysDirectly() {
        val online = read("java/com/gusi/music/local/ui/OnlineFragment.kt")
        val showSongs = online.substringAfter("private fun showSongs(")
        assertTrue("进入歌曲列表需退出选择态", showSongs.substringBefore("showResultArea()").contains("selection.exit()"))
        assertTrue("轻触条目需直接调用播放", showSongs.contains("onItemClick = { i -> playOnline(i, appendNext = false) }"))
        assertTrue("playOnline 需调用 PlaybackManager.playTrack", showSongs.contains("PlaybackManager.playTrack(track.id, ids)"))
    }

    @Test
    fun versionIs1032Code33() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 45"))
        assertTrue(gradle.contains("versionName = \"1.0.44\""))
        assertTrue(read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains("古四音乐 v1.0.44"))
        assertTrue(File("../tools/build-release-signed.bat").readText(Charsets.UTF_8).contains("1.0.44"))
    }
}
