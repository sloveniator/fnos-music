package com.gusi.music.local

import com.gusi.music.local.db.Database
import com.gusi.music.local.library.BatchOps
import com.gusi.music.local.model.Playlist
import com.gusi.music.local.model.Track
import com.gusi.music.local.online.OnlineCollection
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File

/** v1.0.36：网易云式音乐库三分区框架与歌曲/歌单/收藏跨类流转。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1034ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun librarySectionsAndEntrySwitchAreWired() {
        val xml = read("res/layout/fragment_playlists.xml")
        for (id in listOf("lib_tab_fav_songs", "lib_tab_fav_playlists", "lib_tab_created",
            "lib_section_fav_songs", "lib_section_fav_playlists", "lib_section_created",
            "lib_fav_songs_list", "lib_fav_songs_empty", "lib_fav_playlists_empty", "lib_created_empty",
            "pl_favorite", "pl_recent", "pl_trash", "pl_create", "pl_online_header", "pl_online_list", "pl_list")) {
            assertTrue("音乐库布局缺少 $id", xml.contains("android:id=\"@+id/$id\""))
        }
        assertTrue("三分区切换使用选中/未选中芯片", xml.contains("@drawable/bg_fx_chip_on") && xml.contains("@drawable/bg_fx_chip"))
        assertTrue("分组间距遵循 8px 基线", xml.contains("@dimen/space_100") && xml.contains("@dimen/space_150") && xml.contains("@dimen/space_200"))

        val frag = read("java/com/gusi/music/local/ui/PlaylistsFragment.kt")
        assertTrue("分区常量完整", frag.contains("SECTION_FAV_SONGS = \"fav_songs\"") &&
            frag.contains("SECTION_FAV_PLAYLISTS = \"fav_playlists\"") && frag.contains("SECTION_CREATED = \"created\""))
        val selectBlock = frag.substringAfter("fun selectSection(name: String)").substringBefore("override fun onResume()")
        assertTrue("分区切换入口可调用并从数据库重读同步", selectBlock.contains("refresh()") && frag.contains("renderSections()"))
        assertTrue("喜欢歌曲预览支持菜单操作与刷新", frag.contains("sourcePlaylistId = Playlist.FAVORITE_ID"))
        assertTrue("在线收藏歌单保持单一事实源", frag.contains("App.db.onlineCollectionFavorites()") && frag.contains("openOnlineCollection("))

        val main = read("java/com/gusi/music/local/ui/MainActivity.kt")
        val home = read("java/com/gusi/music/local/ui/HomeFragment.kt")
        assertTrue("首页入口直达音乐库分区", main.contains("fun openLibrary(section: String)") &&
            home.contains("openLibrary(PlaylistsFragment.SECTION_FAV_SONGS)") &&
            home.contains("openLibrary(PlaylistsFragment.SECTION_CREATED)"))
        assertTrue("收藏变更后刷新全部可见页", main.contains("refreshAll()"))
    }

    @Test
    fun transferAndRemoveActionsAreWiredThroughMenuAndBatch() {
        val db = read("java/com/gusi/music/local/db/Database.kt")
        assertTrue("数据库提供单事务转移方法", db.contains("fun moveTracksBetweenPlaylists(fromPlaylistId: Long, toPlaylistId: Long, trackIds: Collection<Long>): Int") &&
            db.contains("writableDatabase.beginTransaction()"))

        val ops = read("java/com/gusi/music/local/library/BatchOps.kt")
        assertTrue("批量动作包含移出与转移", ops.contains("REMOVE_FROM_PLAYLIST") && ops.contains("MOVE_TO_PLAYLIST"))
        val actions = BatchOps.availableActions(emptyList(), emptySet(), 2L)
        assertTrue("非歌单上下文不出现移出/转移", BatchOps.Action.REMOVE_FROM_PLAYLIST !in actions && BatchOps.Action.MOVE_TO_PLAYLIST !in actions)

        val ui = read("java/com/gusi/music/local/ui/Ui.kt")
        assertTrue("单曲菜单支持从本歌单移除与转移", ui.contains("\"从本歌单移除\"") && ui.contains("\"移到其他歌单…\"") &&
            ui.contains("sourcePlaylistId: Long = -1L") && ui.contains("App.db.moveTracksBetweenPlaylists("))
        assertTrue("批量动作含清晰标签与反馈", ui.contains("BatchOps.Action.REMOVE_FROM_PLAYLIST ->") &&
            ui.contains("BatchOps.Action.MOVE_TO_PLAYLIST ->") && ui.contains("已移到「"))

        val detail = read("java/com/gusi/music/local/ui/DetailActivity.kt")
        assertTrue("详情页传入当前歌单并切换批量按钮文案", detail.contains("resolveSourcePlaylistId(type, playlistId)") &&
            detail.contains("b.detailBatchPlaylist.text = if (sourcePlaylistId > 0) \"移出/转移\" else \"加入歌单\"") &&
            detail.contains("sourcePlaylistId = sourcePlaylistId"))
    }

    @Test
    fun realSqliteFlowAcrossFavoritesCreatedPlaylistsAndOnlineFavorites() {
        val db = Database(RuntimeEnvironment.getApplication())
        db.writableDatabase.execSQL("DELETE FROM playlist_items")
        db.writableDatabase.execSQL("DELETE FROM playlists WHERE built_in=0")
        db.writableDatabase.execSQL("DELETE FROM tracks")
        db.writableDatabase.execSQL("DELETE FROM online_collection_favorites")
        val tracks = listOf(
            Track(uri = "file:///library/a.mp3", title = "A", artist = "歌手A", album = "专辑A"),
            Track(uri = "file:///library/b.mp3", title = "B", artist = "歌手B", album = "专辑B"),
            Track(uri = "file:///library/c.mp3", title = "C", artist = "歌手C", album = "专辑C"),
        )
        db.upsertTracks(tracks)
        val ids = db.allTracks().map { it.id }
        assertEquals(3, ids.size)

        db.setFavorite(listOf(ids[0], ids[1]), true)
        assertEquals(2, db.tracksOfPlaylist(Playlist.FAVORITE_ID).size)
        val plA = db.createPlaylist("自建 A")
        val plB = db.createPlaylist("自建 B")
        assertEquals(2, db.playlists().filter { !it.builtIn }.size)

        db.addToPlaylist(plA, listOf(ids[0], ids[2]))
        assertEquals(2, db.tracksOfPlaylist(plA).size)

        // 从「我喜欢的歌曲」转移到「自建 A」：源移除、目标新增
        assertEquals(1, db.moveTracksBetweenPlaylists(Playlist.FAVORITE_ID, plA, listOf(ids[1])))
        assertEquals(1, db.tracksOfPlaylist(Playlist.FAVORITE_ID).size)
        assertEquals(3, db.tracksOfPlaylist(plA).size)
        assertTrue(ids[1] in db.tracksOfPlaylist(plA).map { it.id })

        val oneInA = db.tracksOfPlaylist(plA).first()
        assertEquals(1, BatchOps.apply(db, BatchOps.Action.REMOVE_FROM_PLAYLIST, listOf(oneInA),
            sourcePlaylistId = plA))
        assertEquals(2, db.tracksOfPlaylist(plA).size)

        // 跨自建歌单转移并取消喜欢
        assertEquals(2, db.moveTracksBetweenPlaylists(plA, plB, db.tracksOfPlaylist(plA).map { it.id }))
        assertEquals(0, db.tracksOfPlaylist(plA).size)
        assertEquals(2, db.tracksOfPlaylist(plB).size)
        db.setFavorite(listOf(ids[0]), false)
        assertEquals(0, db.tracksOfPlaylist(Playlist.FAVORITE_ID).size)

        // 我喜欢的歌单：收藏与取消收藏实时同步
        val c = OnlineCollection("wy", "playlist", "123", "网易云歌单", "", "", 10)
        assertTrue(db.toggleOnlineCollectionFavorite(c))
        assertEquals(1, db.onlineCollectionFavorites().size)
        assertFalse(db.toggleOnlineCollectionFavorite(c))
        assertEquals(0, db.onlineCollectionFavorites().size)
    }

    @Test
    fun versionIs1034Code35() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 46"))
        assertTrue(gradle.contains("versionName = \"1.0.45\""))
        assertTrue(read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains("古四音乐 v1.0.45"))
        assertTrue(File("../tools/build-release-signed.bat").readText(Charsets.UTF_8).contains("gusi-music-local-1.0.45-release.apk"))
    }
}
