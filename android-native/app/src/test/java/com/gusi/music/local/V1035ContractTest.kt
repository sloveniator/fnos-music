package com.gusi.music.local

import com.gusi.music.local.db.Database
import com.gusi.music.local.model.PlayMode
import com.gusi.music.local.model.Track
import com.gusi.music.local.playback.PlaybackQueue
import com.gusi.music.local.playback.RecommendationEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File
import kotlin.random.Random

/** v1.0.36：喜欢/不喜欢双偏好、歌曲标签、账号本地持久化与个性化随机推送。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1035ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun preferenceButtonsArePlacedBetweenTitleAndSeekBarInBothOrientations() {
        for (p in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = read(p)
            assertTrue("$p 缺少喜欢按钮", xml.contains("android:id=\"@+id/player_fav\""))
            assertTrue("$p 缺少不喜欢按钮", xml.contains("android:id=\"@+id/player_dislike\""))
            assertTrue("$p 缺少对应矢量图标", xml.contains("@drawable/ic_heart_slash_off") && File("src/main/res/drawable/ic_heart_slash_on.xml").exists())
            val fav = xml.indexOf("android:id=\"@+id/player_fav\"")
            val dislike = xml.indexOf("android:id=\"@+id/player_dislike\"")
            val panel = xml.indexOf("android:id=\"@+id/player_panel\"")
            // v1.0.48：喜欢/不喜欢为唱片周边独立悬浮钮（左下不喜欢/右下喜欢），不在底部面板内
            assertTrue("$p 偏好钮需在面板外、唱片周边", dislike in 1 until panel && fav in 1 until panel)
            assertTrue("$p 两钮成对同一胶囊无文字（爱心/爱心加斜杠）", xml.contains("player_pref_pair") &&
                xml.contains("@drawable/ic_heart_slash_off") &&
                !xml.contains("android:text=\"不喜欢\"") && !xml.contains("android:text=\"喜欢\""))
            val mode = xml.indexOf("android:id=\"@+id/player_mode\"")
            val controls = xml.substring(mode, xml.indexOf("</LinearLayout>", mode))
            assertFalse("$p 底部控制栏不应再含喜欢", controls.contains("player_fav"))
            assertFalse("$p 底部控制栏不应含不喜欢", controls.contains("player_dislike"))
            assertEquals("$p 底部控制栏应为 5 个等权槽", 5, Regex("android:layout_weight=\"1\"").findAll(controls).count())
        }
        val act = read("java/com/gusi/music/local/ui/PlayerActivity.kt")
        assertTrue("播放页接线喜欢与不喜欢并刷新权重", act.contains("b.playerDislike.setOnClickListener") &&
            act.contains("Database.PREF_DISLIKE") && act.contains("PlaybackManager.refreshPersonalization()"))
        assertTrue("账号 Activity 已注册且设置页有入口",
            read("AndroidManifest.xml").contains(".ui.AccountActivity") &&
                read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains("AccountActivity::class.java"))
    }

    @Test
    fun tagsPreferencesAccountsAndSnapshotPersistInLocalFiles() {
        val ctx = RuntimeEnvironment.getApplication()
        val db = Database(ctx)
        db.writableDatabase.execSQL("DELETE FROM song_preferences")
        db.writableDatabase.execSQL("DELETE FROM account_preferences")
        db.writableDatabase.execSQL("DELETE FROM accounts")
        db.writableDatabase.execSQL("DELETE FROM track_tags")
        db.writableDatabase.execSQL("DELETE FROM playlist_items")
        db.writableDatabase.execSQL("DELETE FROM tracks")
        db.switchAccount(0L)

        val tracks = listOf(
            Track(uri = "file:///lib/rock-a.mp3", title = "摇滚 A", artist = "乐队A", album = "摇滚专辑"),
            Track(uri = "file:///lib/pop-b.mp3", title = "流行 B", artist = "歌手B", album = "流行精选"),
            Track(uri = "file:///lib/soft-c.mp3", title = "轻音乐 C", artist = "", album = "钢琴曲"),
        )
        db.upsertTracks(tracks)
        val ids = db.allTracks().map { it.id }
        assertEquals(3, ids.size)
        assertTrue("入库自动推断标签并落库", db.tagsOfTrack(ids[0]).contains("摇滚") && db.tagsOfTrack(ids[1]).contains("流行"))
        db.addTrackTag(ids[0], "夜跑")
        assertTrue(db.tagsOfTrack(ids[0]).contains("夜跑"))
        assertTrue(db.tracksWithTag("摇滚").contains(ids[0]))

        // 访客账号：喜欢 A、不喜欢 B，收藏与权重同步
        db.setPreference(ids[0], Database.PREF_LIKE)
        db.setPreference(ids[1], Database.PREF_DISLIKE)
        assertEquals(setOf(ids[0]), db.likedIds(0L))
        assertEquals(setOf(ids[1]), db.dislikedIds(0L))
        assertEquals(setOf(ids[0]), db.favoriteIds())
        assertTrue("标签亲和度随喜好累计", (db.tagWeights(0L)["摇滚"] ?: 0.0) > 0 && (db.tagWeights(0L)["流行"] ?: 0.0) < 0)
        // 喜欢与不喜欢互斥
        db.setPreference(ids[0], Database.PREF_DISLIKE)
        assertEquals(setOf(ids[1], ids[0]), db.dislikedIds(0L))
        assertEquals(emptySet<Long>(), db.favoriteIds())
        db.setPreference(ids[0], Database.PREF_LIKE)

        val snapshot = db.profileSnapshotFile(0L)
        assertTrue("偏好快照文件写入应用本地文件夹", snapshot.exists() &&
            snapshot.absolutePath.contains(ctx.filesDir.absolutePath))
        val json = db.readProfileSnapshot(0L)
        assertNotNull(json)
        assertTrue(json!!.getJSONArray("likes").length() == 1)
        assertTrue(json.getJSONArray("dislikes").length() == 1)

        // 注册账号 A：独立喜好，不影响访客
        val accA = db.registerAccount("alice", "secret123")
        assertEquals("alice", accA.username)
        assertEquals(emptySet<Long>(), db.likedIds(accA.id))
        db.setPreference(ids[1], Database.PREF_LIKE)
        db.setPreference(ids[2], Database.PREF_DISLIKE)
        assertEquals(setOf(ids[1]), db.favoriteIds())

        // 错误密码被拒绝
        try {
            db.loginAccount("alice", "wrong")
            fail("错误密码应拒绝登录")
        } catch (e: IllegalArgumentException) {
            assertTrue(e.message!!.contains("密码"))
        }
        // 退出回访客，再登录回 A：各自喜好完整恢复
        db.logoutAccount()
        assertEquals(0L, db.activeAccountId())
        assertEquals(setOf(ids[0]), db.likedIds(0L))
        assertEquals(setOf(ids[1]), db.dislikedIds(0L))
        assertEquals(setOf(ids[0]), db.favoriteIds())
        db.loginAccount("alice", "secret123")
        assertEquals(accA.id, db.activeAccountId())
        assertEquals(setOf(ids[1]), db.likedIds(accA.id))
        assertEquals(setOf(ids[2]), db.dislikedIds(accA.id))
        assertEquals(setOf(ids[1]), db.favoriteIds())

        // 模拟重启：重新打开同一个本地数据库，账号与偏好仍可读
        val reopened = Database(ctx)
        assertEquals(accA.id, reopened.activeAccountId())
        assertEquals("alice", reopened.activeAccount()!!.username)
        assertEquals(setOf(ids[1]), reopened.likedIds())
        assertEquals(setOf(ids[2]), reopened.dislikedIds())
        assertTrue(reopened.tagsOfTrack(ids[0]).contains("夜跑"))
        assertTrue("数据库文件位于应用本地目录", ctx.getDatabasePath("gusi_local.db").exists())
    }

    @Test
    fun dislikedSongsAreStronglySuppressedInWeightedRandomAndRecommendation() {
        val engine = RecommendationEngine(
            liked = setOf(1L, 2L),
            disliked = setOf(3L, 4L),
            tagWeights = mapOf("摇滚" to 2.0, "流行" to -2.0),
            trackTags = mapOf(1L to listOf("摇滚"), 2L to listOf("摇滚"), 3L to listOf("流行"), 4L to listOf("摇滚")),
        )
        val wLike = engine.weight(1L)
        val wNeutral = engine.weight(5L)
        val wDislike = engine.weight(3L)
        assertTrue("喜欢权重应显著高于中性", wLike > wNeutral * 3)
        assertTrue("不喜欢权重应显著低于中性", wDislike <= 0.2)
        assertTrue("不喜欢应压制标签正向亲和", engine.weight(4L) <= 0.2)

        val ids = listOf(1L, 2L, 3L, 4L, 5L, 6L)
        val random = Random(20261231)
        val picks = (0 until 3000).map { engine.pickOne(ids, random = random) }
        val likeCount = picks.count { it in setOf(1L, 2L) }
        val dislikeCount = picks.count { it in setOf(3L, 4L) }
        assertTrue("随机播放中喜欢曲目应明显更多（实际 $likeCount/3000）", likeCount > 1800)
        assertTrue("随机播放中不喜欢曲目应显著减少（实际 $dislikeCount/3000）", dislikeCount < 80)

        val q = PlaybackQueue(mutableListOf(1, 2, 3, 4, 5, 6), 0, PlayMode.SHUFFLE, Random(20261231))
        q.updateWeights(engine.weights(ids))
        val qPicks = (0 until 1000).map { q.next(true)!! }
        assertTrue("播放队列随机切歌应偏向喜欢", qPicks.count { it in setOf(1L, 2L) } > 600)
        assertTrue("播放队列随机切歌应压制不喜欢", qPicks.count { it in setOf(3L, 4L) } < 40)
        val sample = engine.weightedSample(ids, 4, random = Random(7))
        assertEquals(4, sample.size)
        assertEquals(4, sample.distinct().size)
    }

    @Test
    fun versionIs1035Code36() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 49"))
        assertTrue(gradle.contains("versionName = \"1.0.48\""))
        assertTrue(read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains("古四音乐 v1.0.48"))
        assertTrue(File("../tools/build-release-signed.bat").readText(Charsets.UTF_8).contains("gusi-music-local-1.0.48-release.apk"))
        assertTrue(read("java/com/gusi/music/local/db/Database.kt").contains("private const val DB_VERSION = 5"))
    }
}
