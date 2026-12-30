package com.gusi.music.local

import com.gusi.music.local.model.Track
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * 真机堆栈回归：resolve-pending 线程调用 updateOnlinePlayUrl 回填直链时
 * 触发 UNIQUE constraint failed: tracks.uri (code 2067) 导致进程被杀。
 *
 * 根因：tracks.uri 同时承担唯一身份（pending://source:id）与可变直链，
 * 两条不同 source_key 的曲目解析到同一 CDN 直链时发生唯一键冲突。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class OnlinePlayUrlTest {

    private fun pendingTrack(key: String, title: String): Track = Track(
        uri = "pending://$key",
        title = title,
        artist = "歌手",
        album = "专辑",
        source = Track.SOURCE_ONLINE,
        sourceKey = key,
    )

    @Test
    fun twoPendingTracksResolvingToSameUrlMustNotConflict() {
        val db = (RuntimeEnvironment.getApplication() as App).let { App.db }
        db.deleteBySourceKey("wy:1001")
        db.deleteBySourceKey("kw:2002")
        val a = pendingTrack("wy:1001", "歌A")
        val b = pendingTrack("kw:2002", "歌B")
        db.upsertTracks(listOf(a, b))
        val insertedA = db.findBySourceKey(a.sourceKey)!!
        val insertedB = db.findBySourceKey(b.sourceKey)!!
        val sharedUrl = "https://cdn.example.com/audio/shared.flac?token=abc"

        db.updateOnlinePlayUrl(insertedA.id, sharedUrl, "[]")
        db.updateOnlinePlayUrl(insertedB.id, sharedUrl, "[]")
        assertEquals("pending://wy:1001", db.getTrack(insertedA.id)!!.uri)
        assertEquals("pending://kw:2002", db.getTrack(insertedB.id)!!.uri)
        assertEquals(sharedUrl, db.getTrack(insertedA.id)!!.playUrl)
        assertEquals(sharedUrl, db.getTrack(insertedB.id)!!.playUrl)
    }

    @Test
    fun resolvedTrackKeepsStableIdentityAndUsesPlayUrl() {
        val db = App.db
        db.deleteBySourceKey("wy:3003")
        val song = pendingTrack("wy:3003", "歌C")
        db.upsertTracks(listOf(song))
        val stored = db.findBySourceKey(song.sourceKey)!!
        val direct = "https://cdn.example.com/audio/c.flac"

        db.updateOnlinePlayUrl(stored.id, direct, "[]", "[00:01.00]词")
        val after = db.getTrack(stored.id)!!
        assertEquals("pending://wy:3003", after.uri)
        assertEquals(direct, after.playUrl)
        assertEquals(direct, after.effectiveUri)
        assertEquals("[00:01.00]词", after.lyricText)
    }

    @Test
    fun upgradeFromV2MigratesDirectUrlsWithoutLosingHistory() {
        val ctx = RuntimeEnvironment.getApplication()
        val legacy = ctx.openOrCreateDatabase("online_play_url_v2.db", 0, null)
        legacy.execSQL(
            """
            CREATE TABLE tracks (
                id INTEGER PRIMARY KEY AUTOINCREMENT, uri TEXT NOT NULL UNIQUE,
                title TEXT NOT NULL DEFAULT '', artist TEXT NOT NULL DEFAULT '', album TEXT NOT NULL DEFAULT '',
                duration_ms INTEGER NOT NULL DEFAULT 0, size_bytes INTEGER NOT NULL DEFAULT 0,
                folder TEXT NOT NULL DEFAULT '', lyrics_path TEXT,
                source TEXT NOT NULL DEFAULT 'mediastore', added_at INTEGER NOT NULL DEFAULT 0,
                deleted INTEGER NOT NULL DEFAULT 0, play_pos INTEGER NOT NULL DEFAULT 0,
                play_count INTEGER NOT NULL DEFAULT 0, last_played INTEGER NOT NULL DEFAULT 0,
                pic TEXT NOT NULL DEFAULT '', source_key TEXT NOT NULL DEFAULT '',
                rate REAL NOT NULL DEFAULT 1.0, lyric_text TEXT NOT NULL DEFAULT '', headers TEXT NOT NULL DEFAULT ''
            )
            """.trimIndent()
        )
        legacy.execSQL(
            "INSERT INTO tracks (uri,title,source,source_key,play_count) VALUES (?,?,?,?,?)",
            arrayOf("https://cdn.example.com/old1.flac", "旧歌1", "online", "wy:9001", "7")
        )
        legacy.execSQL(
            "INSERT INTO tracks (uri,title,source,source_key,play_count) VALUES (?,?,?,?,?)",
            arrayOf("https://cdn.example.com/old2.flac", "旧歌2", "online", "kw:9002", "3")
        )

        App.db.onUpgrade(legacy, 2, 3)

        legacy.rawQuery("SELECT uri, play_url, play_count FROM tracks ORDER BY id", null).use { c ->
            assertEquals(2, c.count)
            c.moveToNext()
            assertEquals("pending://wy:9001", c.getString(0))
            assertEquals("https://cdn.example.com/old1.flac", c.getString(1))
            assertEquals(7, c.getInt(2))
            c.moveToNext()
            assertEquals("pending://kw:9002", c.getString(0))
            assertEquals("https://cdn.example.com/old2.flac", c.getString(1))
            assertEquals(3, c.getInt(2))
        }
        legacy.close()
        ctx.deleteDatabase("online_play_url_v2.db")
    }
}
