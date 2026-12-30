package com.gusi.music.local.db

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.math.BigInteger
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Locale
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec
import com.gusi.music.local.model.LibraryStats
import com.gusi.music.local.online.OnlineCollection
import com.gusi.music.local.model.Playlist
import com.gusi.music.local.model.Track

/** 本地曲库唯一真相：曲目、歌单、收藏、最近播放、回收站与设置全部落在本机 SQLite。 */
class Database(context: Context) : SQLiteOpenHelper(context, DB_NAME, null, DB_VERSION) {

    private val appContext: Context = context

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE tracks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                uri TEXT NOT NULL UNIQUE,
                title TEXT NOT NULL DEFAULT '',
                artist TEXT NOT NULL DEFAULT '',
                album TEXT NOT NULL DEFAULT '',
                duration_ms INTEGER NOT NULL DEFAULT 0,
                size_bytes INTEGER NOT NULL DEFAULT 0,
                folder TEXT NOT NULL DEFAULT '',
                lyrics_path TEXT,
                source TEXT NOT NULL DEFAULT 'mediastore',
                added_at INTEGER NOT NULL DEFAULT 0,
                deleted INTEGER NOT NULL DEFAULT 0,
                play_pos INTEGER NOT NULL DEFAULT 0,
                play_count INTEGER NOT NULL DEFAULT 0,
                last_played INTEGER NOT NULL DEFAULT 0,
                pic TEXT NOT NULL DEFAULT '',
                source_key TEXT NOT NULL DEFAULT '',
                rate REAL NOT NULL DEFAULT 1.0,
                lyric_text TEXT NOT NULL DEFAULT '',
                headers TEXT NOT NULL DEFAULT '',
                play_url TEXT NOT NULL DEFAULT ''
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE online_sources (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL DEFAULT '',
                kind TEXT NOT NULL DEFAULT 'builtin',
                version TEXT NOT NULL DEFAULT '',
                script TEXT NOT NULL DEFAULT '',
                url TEXT NOT NULL DEFAULT '',
                enabled INTEGER NOT NULL DEFAULT 1,
                status TEXT NOT NULL DEFAULT '',
                updated_at INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE webdav_accounts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                url TEXT NOT NULL,
                username TEXT NOT NULL DEFAULT '',
                password TEXT NOT NULL DEFAULT '',
                enabled INTEGER NOT NULL DEFAULT 1,
                updated_at INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE webdav_index (
                account_id INTEGER NOT NULL,
                path TEXT NOT NULL,
                name TEXT NOT NULL DEFAULT '',
                is_dir INTEGER NOT NULL DEFAULT 0,
                size_bytes INTEGER NOT NULL DEFAULT 0,
                modified INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (account_id, path)
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE playlists (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                built_in INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE playlist_items (
                playlist_id INTEGER NOT NULL,
                track_id INTEGER NOT NULL,
                position INTEGER NOT NULL DEFAULT 0,
                added_at INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (playlist_id, track_id)
            )
            """.trimIndent()
        )
        db.execSQL("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        db.execSQL(
            """
            CREATE TABLE online_collection_favorites (
                key TEXT PRIMARY KEY,
                source TEXT NOT NULL DEFAULT '',
                type TEXT NOT NULL DEFAULT 'playlist',
                col_id TEXT NOT NULL DEFAULT '',
                name TEXT NOT NULL DEFAULT '',
                pic TEXT NOT NULL DEFAULT '',
                desc TEXT NOT NULL DEFAULT '',
                song_count INTEGER NOT NULL DEFAULT 0,
                added_at INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE accounts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                display_name TEXT NOT NULL DEFAULT '',
                password_hash TEXT NOT NULL DEFAULT '',
                salt TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL DEFAULT 0,
                last_login INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE song_preferences (
                account_id INTEGER NOT NULL DEFAULT 0,
                track_id INTEGER NOT NULL,
                preference INTEGER NOT NULL DEFAULT 0,
                updated_at INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (account_id, track_id)
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE track_tags (
                track_id INTEGER NOT NULL,
                tag TEXT NOT NULL,
                PRIMARY KEY (track_id, tag)
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE account_preferences (
                account_id INTEGER NOT NULL DEFAULT 0,
                key TEXT NOT NULL,
                value TEXT NOT NULL DEFAULT '',
                PRIMARY KEY (account_id, key)
            )
            """.trimIndent()
        )
        val fav = ContentValues().apply {
            put("id", Playlist.FAVORITE_ID)
            put("name", Playlist.FAVORITE_NAME)
            put("built_in", 1)
            put("created_at", System.currentTimeMillis())
        }
        db.insert("playlists", null, fav)
        seedDefaultAccountPreferences(db, 0L)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // v1 -> v2：在线/WebDAV 扩展字段与源/账号/索引表；不清空用户曲库
        if (oldVersion < 2) {
            val addCols = listOf(
                "ALTER TABLE tracks ADD COLUMN pic TEXT NOT NULL DEFAULT ''",
                "ALTER TABLE tracks ADD COLUMN source_key TEXT NOT NULL DEFAULT ''",
                "ALTER TABLE tracks ADD COLUMN rate REAL NOT NULL DEFAULT 1.0",
                "ALTER TABLE tracks ADD COLUMN lyric_text TEXT NOT NULL DEFAULT ''",
                "ALTER TABLE tracks ADD COLUMN headers TEXT NOT NULL DEFAULT ''",
            )
            addCols.forEach { runCatching { db.execSQL(it) } }
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS online_sources (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'builtin',
                    version TEXT NOT NULL DEFAULT '', script TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '',
                    enabled INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL DEFAULT 0
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS webdav_accounts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, url TEXT NOT NULL,
                    username TEXT NOT NULL DEFAULT '', password TEXT NOT NULL DEFAULT '',
                    enabled INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL DEFAULT 0
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS webdav_index (
                    account_id INTEGER NOT NULL, path TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
                    is_dir INTEGER NOT NULL DEFAULT 0, size_bytes INTEGER NOT NULL DEFAULT 0,
                    modified INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (account_id, path)
                )
                """.trimIndent()
            )
        }
        // v3 -> v4：在线歌单收藏，独立于本地曲目 id，避免在线曲目重新入库导致收藏丢失。
        if (oldVersion < 4) {
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS online_collection_favorites (
                    key TEXT PRIMARY KEY,
                    source TEXT NOT NULL DEFAULT '',
                    type TEXT NOT NULL DEFAULT 'playlist',
                    col_id TEXT NOT NULL DEFAULT '',
                    name TEXT NOT NULL DEFAULT '',
                    pic TEXT NOT NULL DEFAULT '',
                    desc TEXT NOT NULL DEFAULT '',
                    song_count INTEGER NOT NULL DEFAULT 0,
                    added_at INTEGER NOT NULL DEFAULT 0
                )
                """.trimIndent()
            )
        }
        // v2 -> v3：直链与稳定身份分离。uri 不再承载可变的 CDN 直链，避免回填撞 UNIQUE 约束。
        if (oldVersion < 3) {
            runCatching { db.execSQL("ALTER TABLE tracks ADD COLUMN play_url TEXT NOT NULL DEFAULT ''") }
            db.execSQL(
                "UPDATE tracks SET play_url = uri WHERE uri LIKE 'http://%' OR uri LIKE 'https://%'"
            )
            db.execSQL(
                """
                UPDATE tracks SET uri = 'pending://' || source_key
                WHERE (uri LIKE 'http://%' OR uri LIKE 'https://%')
                  AND source_key <> ''
                  AND NOT EXISTS (SELECT 1 FROM tracks t2 WHERE t2.uri = 'pending://' || tracks.source_key)
                """.trimIndent()
            )
        }
        // v4 -> v5：账号、喜欢/不喜欢偏好、歌曲标签与账号偏好；既有收藏无损迁移到访客账号 0。
        if (oldVersion < 5) {
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS accounts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL UNIQUE,
                    display_name TEXT NOT NULL DEFAULT '',
                    password_hash TEXT NOT NULL DEFAULT '',
                    salt TEXT NOT NULL DEFAULT '',
                    created_at INTEGER NOT NULL DEFAULT 0,
                    last_login INTEGER NOT NULL DEFAULT 0
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS song_preferences (
                    account_id INTEGER NOT NULL DEFAULT 0,
                    track_id INTEGER NOT NULL,
                    preference INTEGER NOT NULL DEFAULT 0,
                    updated_at INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (account_id, track_id)
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS track_tags (
                    track_id INTEGER NOT NULL,
                    tag TEXT NOT NULL,
                    PRIMARY KEY (track_id, tag)
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS account_preferences (
                    account_id INTEGER NOT NULL DEFAULT 0,
                    key TEXT NOT NULL,
                    value TEXT NOT NULL DEFAULT '',
                    PRIMARY KEY (account_id, key)
                )
                """.trimIndent()
            )
            seedDefaultAccountPreferences(db, 0L)
            if (tableExists(db, "playlist_items")) {
                db.execSQL(
                    """
                    INSERT OR IGNORE INTO song_preferences (account_id, track_id, preference, updated_at)
                    SELECT 0, track_id, 1, added_at FROM playlist_items WHERE playlist_id=?
                    """,
                    arrayOf(Playlist.FAVORITE_ID.toString())
                )
            }
            if (tableExists(db, "tracks")) {
                // 升级期间禁止再调用 getReadableDatabase，否则 Android 会抛 getDatabase called recursively。
                db.rawQuery("SELECT id, title, artist, album, folder, source FROM tracks", emptyArray()).use { c ->
                    while (c.moveToNext()) {
                        val tid = c.getLong(0)
                        if (tid <= 0) continue
                        storeInferredTags(db, tid, Track(
                            id = tid,
                            uri = "",
                            title = c.getString(1).orEmpty(),
                            artist = c.getString(2).orEmpty(),
                            album = c.getString(3).orEmpty(),
                            folder = c.getString(4).orEmpty(),
                            source = c.getString(5).orEmpty(),
                        ))
                    }
                }
            }
        }
    }

    private fun tableExists(db: SQLiteDatabase, name: String): Boolean =
        db.rawQuery("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", arrayOf(name)).use { it.moveToNext() }

    @Synchronized
    fun upsertTracks(items: List<Track>): Pair<Int, Int> {
        var inserted = 0
        var updated = 0
        writableDatabase.beginTransaction()
        try {
            items.forEach { t ->
                val existing = rawQueryOne("SELECT id, deleted, play_pos, play_count, last_played FROM tracks WHERE uri=?", arrayOf(t.uri))
                if (existing == null) {
                    writableDatabase.insert("tracks", null, t.toValues(0, false, 0, 0, 0))
                    inserted++
                } else {
                    val id = existing[0]
                    val cv = t.toValues(
                        id,
                        existing[1] != 0L,
                        existing[2],
                        existing[3].toInt(),
                        existing[4],
                    )
                    val changed = writableDatabase.update("tracks", cv, "id=?", arrayOf(id.toString()))
                    if (changed > 0) updated++
                }
                val tid = existing?.get(0) ?: rawQueryOne("SELECT id FROM tracks WHERE uri=?", arrayOf(t.uri))?.firstOrNull()
                if (tid != null) storeInferredTags(writableDatabase, tid, t)
            }
            writableDatabase.setTransactionSuccessful()
        } finally {
            writableDatabase.endTransaction()
        }
        return inserted to updated
    }

    /**
     * 本地曲库列表（全部歌曲 / 文件夹 / 专辑 / 歌手 / 为你推荐 / 全库漫游）。
     * 排除在线 pending:// 缓存：在线歌单展开时也会幂等入库以支持稳定身份与惰性解析，
     * 这些曲目只能通过 getTrack / findBySourceKey 按 id 访问，不并入本地曲库。
     */
    @Synchronized
    fun allTracks(includeDeleted: Boolean = false): List<Track> {
        val where = if (includeDeleted) "source <> ?" else "deleted=0 AND source <> ?"
        val sql = "SELECT * FROM tracks WHERE $where ORDER BY title COLLATE NOCASE, artist COLLATE NOCASE"
        return queryTracks(sql, arrayOf(Track.SOURCE_ONLINE))
    }

    @Synchronized
    fun getTrack(id: Long): Track? = queryTracks("SELECT * FROM tracks WHERE id=?", arrayOf(id.toString())).firstOrNull()

    /** 惰性解析完成后只回填 play_url/请求头/歌词；稳定身份 uri 永不覆写，避免撞 UNIQUE 约束。 */
    @Synchronized
    fun updateOnlinePlayUrl(trackId: Long, playUrl: String, headers: String, lyricText: String = "") {
        val cv = ContentValues().apply {
            put("play_url", playUrl)
            put("headers", headers)
            put("lyric_text", lyricText)
        }
        writableDatabase.update("tracks", cv, "id=?", arrayOf(trackId.toString()))
    }

    /** 直链播放失败后清掉坏地址，保留 pending:// 稳定身份以便下次重新解析。 */
    @Synchronized
    fun clearOnlinePlayUrl(trackId: Long) {
        val cv = ContentValues().apply { put("play_url", "") }
        writableDatabase.update("tracks", cv, "id=?", arrayOf(trackId.toString()))
    }

    @Synchronized
    fun setDeleted(ids: Collection<Long>, deleted: Boolean) {
        if (ids.isEmpty()) return
        writableDatabase.beginTransaction()
        try {
            val cv = ContentValues().apply { put("deleted", if (deleted) 1 else 0) }
            ids.chunked(400).forEach { chunk ->
                val marks = chunk.joinToString(",") { "?" }
                writableDatabase.update("tracks", cv, "id IN ($marks)", chunk.map { it.toString() }.toTypedArray())
            }
            writableDatabase.setTransactionSuccessful()
        } finally {
            writableDatabase.endTransaction()
        }
    }

    /** 清除「导入指定文件夹」产生的曲库记录，不删除设备上的音频文件。 */
    @Synchronized
    fun clearImported() {
        writableDatabase.beginTransaction()
        try {
            val ids = queryTracks("SELECT id FROM tracks WHERE source=?", arrayOf(Track.SOURCE_IMPORTED)).map { it.id }
            ids.chunked(400).forEach { chunk ->
                val marks = chunk.joinToString(",") { "?" }
                val args = chunk.map { it.toString() }.toTypedArray()
                writableDatabase.delete("playlist_items", "track_id IN ($marks)", args)
                writableDatabase.delete("tracks", "id IN ($marks)", args)
            }
            writableDatabase.setTransactionSuccessful()
        } finally {
            writableDatabase.endTransaction()
        }
    }

    @Synchronized
    fun deleteBySourceKey(key: String) {
        if (key.isBlank()) return
        writableDatabase.delete("tracks", "source_key=?", arrayOf(key))
    }

    @Synchronized
    fun deleteWebDavTracks(accountId: Long) {
        writableDatabase.delete("tracks", "source=? AND source_key LIKE ?",
            arrayOf(Track.SOURCE_WEBDAV, "webdav:$accountId:%"))
    }

    @Synchronized
    fun findBySourceKey(key: String): Track? =
        queryTracks("SELECT * FROM tracks WHERE source_key=? LIMIT 1", arrayOf(key)).firstOrNull()

    @Synchronized
    fun findByUri(uri: String): Track? =
        queryTracks("SELECT * FROM tracks WHERE uri=? LIMIT 1", arrayOf(uri)).firstOrNull()

    @Synchronized
    fun importedCount(): Int {
        var count = 0
        rawQuery("SELECT COUNT(*) FROM tracks WHERE source=?", arrayOf(Track.SOURCE_IMPORTED)).use { c ->
            if (c.moveToNext()) count = c.getInt(0)
        }
        return count
    }

    @Synchronized
    fun emptyTrash() {
        writableDatabase.beginTransaction()
        try {
            val ids = queryTracks("SELECT * FROM tracks WHERE deleted=1", emptyArray()).map { it.id }
            ids.chunked(400).forEach { chunk ->
                val marks = chunk.joinToString(",") { "?" }
                val args = chunk.map { it.toString() }.toTypedArray()
                writableDatabase.delete("playlist_items", "track_id IN ($marks)", args)
                writableDatabase.delete("tracks", "id IN ($marks)", args)
            }
            writableDatabase.setTransactionSuccessful()
        } finally {
            writableDatabase.endTransaction()
        }
    }

    @Synchronized
    fun isFavorite(trackId: Long): Boolean =
        rawQueryOne("SELECT 1 FROM playlist_items WHERE playlist_id=? AND track_id=?", arrayOf(Playlist.FAVORITE_ID.toString(), trackId.toString())) != null

    @Synchronized
    fun favoriteIds(): Set<Long> {
        val out = HashSet<Long>()
        rawQuery("SELECT track_id FROM playlist_items WHERE playlist_id=?", arrayOf(Playlist.FAVORITE_ID.toString())).use { c ->
            while (c.moveToNext()) out.add(c.getLong(0))
        }
        return out
    }

    @Synchronized
    fun toggleFavorite(trackId: Long): Boolean {
        val added = !isFavorite(trackId)
        setPreference(trackId, if (added) PREF_LIKE else PREF_NONE)
        return added
    }

    @Synchronized
    fun playlists(): List<Playlist> {
        val out = ArrayList<Playlist>()
        rawQuery("SELECT id, name, built_in, created_at FROM playlists ORDER BY built_in DESC, created_at ASC", emptyArray()).use { c ->
            while (c.moveToNext()) out.add(Playlist(c.getLong(0), c.getString(1), c.getInt(2) != 0, c.getLong(3)))
        }
        return out
    }

    @Synchronized
    fun createPlaylist(name: String): Long {
        val cv = ContentValues().apply {
            put("name", name)
            put("built_in", 0)
            put("created_at", System.currentTimeMillis())
        }
        return writableDatabase.insert("playlists", null, cv)
    }

    @Synchronized
    fun renamePlaylist(id: Long, name: String) {
        writableDatabase.update("playlists", ContentValues().apply { put("name", name) }, "id=? AND built_in=0", arrayOf(id.toString()))
    }

    @Synchronized
    fun deletePlaylist(id: Long) {
        if (id == Playlist.FAVORITE_ID) return
        writableDatabase.beginTransaction()
        try {
            writableDatabase.delete("playlist_items", "playlist_id=?", arrayOf(id.toString()))
            writableDatabase.delete("playlists", "id=? AND built_in=0", arrayOf(id.toString()))
            writableDatabase.setTransactionSuccessful()
        } finally {
            writableDatabase.endTransaction()
        }
    }

    @Synchronized
    fun addToPlaylist(playlistId: Long, trackIds: Collection<Long>) {
        writableDatabase.beginTransaction()
        try {
            trackIds.forEach { id ->
                val cv = ContentValues().apply {
                    put("playlist_id", playlistId)
                    put("track_id", id)
                    put("position", 0)
                    put("added_at", System.currentTimeMillis())
                }
                writableDatabase.insertWithOnConflict("playlist_items", null, cv, SQLiteDatabase.CONFLICT_IGNORE)
            }
            writableDatabase.setTransactionSuccessful()
        } finally {
            writableDatabase.endTransaction()
        }
    }

    @Synchronized
    fun removeFromPlaylist(playlistId: Long, trackId: Long) {
        writableDatabase.delete("playlist_items", "playlist_id=? AND track_id=?", arrayOf(playlistId.toString(), trackId.toString()))
    }

    @Synchronized
    fun removeFromPlaylist(playlistId: Long, trackIds: Collection<Long>) {
        if (trackIds.isEmpty()) return
        writableDatabase.beginTransaction()
        try {
            trackIds.chunked(400).forEach { chunk ->
                val marks = chunk.joinToString(",") { "?" }
                val args = arrayOf(playlistId.toString()) + chunk.map { it.toString() }.toTypedArray()
                writableDatabase.delete("playlist_items", "playlist_id=? AND track_id IN ($marks)", args)
            }
            writableDatabase.setTransactionSuccessful()
        } finally {
            writableDatabase.endTransaction()
        }
        if (playlistId == Playlist.FAVORITE_ID) {
            trackIds.distinct().forEach { tid ->
                if (preferenceOf(tid) == PREF_LIKE) setPreference(tid, PREF_NONE)
            }
        }
    }

    @Synchronized
    fun setFavorite(ids: Collection<Long>, favorite: Boolean) {
        ids.forEach { id ->
            val old = preferenceOf(id)
            if (favorite) setPreference(id, PREF_LIKE)
            else if (old == PREF_LIKE) setPreference(id, PREF_NONE)
        }
    }

    /** 单事务把曲目从源歌单（含「我喜欢」）转移到目标歌单，返回实际从源移出的曲目数。 */
    @Synchronized
    fun moveTracksBetweenPlaylists(fromPlaylistId: Long, toPlaylistId: Long, trackIds: Collection<Long>): Int {
        if (fromPlaylistId == toPlaylistId) return 0
        val ids = trackIds.distinct()
        if (ids.isEmpty()) return 0
        var moved = 0
        writableDatabase.beginTransaction()
        try {
            val now = System.currentTimeMillis()
            ids.chunked(400).forEach { chunk ->
                val marks = chunk.joinToString(",") { "?" }
                val args = arrayOf(fromPlaylistId.toString()) + chunk.map { it.toString() }.toTypedArray()
                moved += writableDatabase.delete("playlist_items", "playlist_id=? AND track_id IN ($marks)", args)
                chunk.forEach { tid ->
                    val cv = ContentValues().apply {
                        put("playlist_id", toPlaylistId)
                        put("track_id", tid)
                        put("position", 0)
                        put("added_at", now)
                    }
                    writableDatabase.insertWithOnConflict("playlist_items", null, cv, SQLiteDatabase.CONFLICT_IGNORE)
                }
            }
            writableDatabase.setTransactionSuccessful()
        } finally {
            writableDatabase.endTransaction()
        }
        if (fromPlaylistId == Playlist.FAVORITE_ID && moved > 0) {
            ids.forEach { tid -> if (preferenceOf(tid) == PREF_LIKE) setPreference(tid, PREF_NONE) }
        }
        return moved
    }

    @Synchronized
    fun tracksOfPlaylist(playlistId: Long): List<Track> {
        val sql = """
            SELECT t.* FROM tracks t INNER JOIN playlist_items pi ON pi.track_id=t.id
            WHERE pi.playlist_id=? AND t.deleted=0 ORDER BY pi.added_at DESC, t.title COLLATE NOCASE
        """.trimIndent()
        return queryTracks(sql, arrayOf(playlistId.toString()))
    }

    /** 在线歌单收藏按「来源:类型:ID」稳定身份存储，不依赖可变的本地曲目 id。 */
    @Synchronized
    fun isOnlineCollectionFavorited(key: String): Boolean =
        rawQueryOne("SELECT 1 FROM online_collection_favorites WHERE key=?", arrayOf(key)) != null

    @Synchronized
    fun toggleOnlineCollectionFavorite(c: OnlineCollection): Boolean {
        if (isOnlineCollectionFavorited(c.favoriteKey)) {
            writableDatabase.delete("online_collection_favorites", "key=?", arrayOf(c.favoriteKey))
            return false
        }
        val cv = ContentValues().apply {
            put("key", c.favoriteKey)
            put("source", c.source)
            put("type", c.type)
            put("col_id", c.id)
            put("name", c.name)
            put("pic", c.pic)
            put("desc", c.desc)
            put("song_count", c.songCount)
            put("added_at", System.currentTimeMillis())
        }
        writableDatabase.insertWithOnConflict("online_collection_favorites", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
        return true
    }

    @Synchronized
    fun onlineCollectionFavorites(): List<OnlineCollection> {
        val out = mutableListOf<OnlineCollection>()
        rawQuery(
            "SELECT source, type, col_id, name, pic, desc, song_count FROM online_collection_favorites ORDER BY added_at DESC",
            emptyArray(),
        ).use { c ->
            while (c.moveToNext()) {
                out.add(OnlineCollection(
                    source = c.getString(0),
                    type = c.getString(1),
                    id = c.getString(2),
                    name = c.getString(3),
                    pic = c.getString(4),
                    desc = c.getString(5),
                    songCount = c.getInt(6),
                ))
            }
        }
        return out
    }

    @Synchronized
    fun recentTracks(limit: Int = 20): List<Track> =
        queryTracks("SELECT * FROM tracks WHERE deleted=0 AND last_played>0 ORDER BY last_played DESC LIMIT ?", arrayOf(limit.toString()))

    @Synchronized
    fun search(query: String): List<Track> {
        val q = query.trim()
        if (q.isEmpty()) return emptyList()
        val like = "%$q%"
        return queryTracks(
            "SELECT * FROM tracks WHERE deleted=0 AND (title LIKE ? OR artist LIKE ? OR album LIKE ? OR folder LIKE ?) ORDER BY title COLLATE NOCASE LIMIT 300",
            arrayOf(like, like, like, like),
        )
    }

    @Synchronized
    fun markPlayed(trackId: Long, positionMs: Long = 0) {
        writableDatabase.execSQL(
            "UPDATE tracks SET last_played=?, play_count=play_count+1, play_pos=? WHERE id=?",
            arrayOf(System.currentTimeMillis().toString(), positionMs.toString(), trackId.toString()),
        )
    }

    @Synchronized
    fun updatePlayPos(trackId: Long, positionMs: Long) {
        writableDatabase.execSQL("UPDATE tracks SET play_pos=? WHERE id=?", arrayOf(positionMs.toString(), trackId.toString()))
    }

    @Synchronized
    fun stats(): LibraryStats {
        var tracks = 0
        var trash = 0
        var bytes = 0L
        // 本地曲库口径：仅统计本机音频文件（MediaStore / 导入），排除 pending:// 在线缓存、WebDAV 与回收站。
        rawQuery(
            "SELECT COUNT(*), COALESCE(SUM(size_bytes),0) FROM tracks WHERE deleted=0 AND source IN (?,?)",
            arrayOf(Track.SOURCE_MEDIASTORE, Track.SOURCE_IMPORTED)
        ).use { c ->
            if (c.moveToNext()) {
                tracks = c.getInt(0)
                bytes = c.getLong(1)
            }
        }
        rawQuery("SELECT COUNT(*) FROM tracks WHERE deleted=1", emptyArray()).use { c ->
            if (c.moveToNext()) trash = c.getInt(0)
        }
        var playlists = 0
        rawQuery("SELECT COUNT(*) FROM playlists", emptyArray()).use { c ->
            if (c.moveToNext()) playlists = c.getInt(0)
        }
        // 歌单总数包含在线收藏歌单，与「歌单」页展示口径一致
        rawQuery("SELECT COUNT(*) FROM online_collection_favorites", emptyArray()).use { c ->
            if (c.moveToNext()) playlists += c.getInt(0)
        }
        return LibraryStats(tracks, playlists, trash, bytes)
    }

    @Synchronized
    fun getSetting(key: String, default: String = ""): String {
        var out = default
        rawQuery("SELECT value FROM settings WHERE key=?", arrayOf(key)).use { c ->
            if (c.moveToNext()) out = c.getString(0)
        }
        return out
    }

    @Synchronized
    fun setSetting(key: String, value: String) {
        val cv = ContentValues().apply { put("key", key); put("value", value) }
        writableDatabase.insertWithOnConflict("settings", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    private fun Track.toValues(
        id: Long,
        deleted: Boolean,
        playPos: Long,
        playCount: Int,
        lastPlayed: Long,
    ): ContentValues = ContentValues().apply {
        if (id > 0) put("id", id)
        put("uri", uri)
        put("title", title)
        put("artist", artist)
        put("album", album)
        put("duration_ms", durationMs)
        put("size_bytes", sizeBytes)
        put("folder", folder)
        put("lyrics_path", lyricsPath)
        put("source", source)
        put("added_at", if (id > 0) addedAt else (if (addedAt > 0) addedAt else System.currentTimeMillis()))
        put("deleted", if (deleted) 1 else 0)
        put("play_pos", playPos)
        put("play_count", playCount)
        put("last_played", lastPlayed)
        put("pic", pic)
        put("source_key", sourceKey)
        put("rate", rate.toDouble())
        put("lyric_text", lyricText)
        put("headers", headers)
        put("play_url", playUrl)
    }

    private fun rawQuery(sql: String, args: Array<String>) = readableDatabase.rawQuery(sql, args)

    private fun rawQueryOne(sql: String, args: Array<String>) = rawQuery(sql, args).use { c ->
        if (c.moveToNext()) {
            val cols = ArrayList<Long>()
            for (i in 0 until c.columnCount) cols.add(if (c.isNull(i)) -1L else c.getLong(i))
            cols
        } else null
    }

    private fun queryTracks(sql: String, args: Array<String>): List<Track> {
        val out = ArrayList<Track>()
        rawQuery(sql, args).use { c ->
            while (c.moveToNext()) {
                out.add(
                    Track(
                        id = c.getLong(c.getColumnIndexOrThrow("id")),
                        uri = c.getString(c.getColumnIndexOrThrow("uri")),
                        title = c.getString(c.getColumnIndexOrThrow("title")).orEmpty(),
                        artist = c.getString(c.getColumnIndexOrThrow("artist")).orEmpty(),
                        album = c.getString(c.getColumnIndexOrThrow("album")).orEmpty(),
                        durationMs = c.getLong(c.getColumnIndexOrThrow("duration_ms")),
                        sizeBytes = c.getLong(c.getColumnIndexOrThrow("size_bytes")),
                        folder = c.getString(c.getColumnIndexOrThrow("folder")).orEmpty(),
                        lyricsPath = c.getString(c.getColumnIndexOrThrow("lyrics_path")),
                        source = c.getString(c.getColumnIndexOrThrow("source")).orEmpty(),
                        addedAt = c.getLong(c.getColumnIndexOrThrow("added_at")),
                        deleted = c.getInt(c.getColumnIndexOrThrow("deleted")) != 0,
                        playPos = c.getLong(c.getColumnIndexOrThrow("play_pos")),
                        playCount = c.getInt(c.getColumnIndexOrThrow("play_count")),
                        lastPlayed = c.getLong(c.getColumnIndexOrThrow("last_played")),
                        pic = colStr(c, "pic"),
                        sourceKey = colStr(c, "source_key"),
                        rate = runCatching { c.getDouble(c.getColumnIndexOrThrow("rate")).toFloat() }.getOrDefault(1f),
                        lyricText = colStr(c, "lyric_text"),
                        headers = colStr(c, "headers"),
                        playUrl = colStr(c, "play_url"),
                    )
                )
            }
        }
        return out
    }

    private fun colStr(c: android.database.Cursor, name: String): String {
        val i = c.getColumnIndex(name)
        return if (i >= 0 && !c.isNull(i)) c.getString(i).orEmpty() else ""
    }

    // ---------------- 在线数据源（内置 + 第三方 JS + 启动自动更新） ----------------

    data class OnlineSourceRow(
        val id: String,
        val name: String,
        val kind: String,
        val version: String,
        val script: String,
        val url: String,
        val enabled: Boolean,
        val status: String,
        val updatedAt: Long,
    )

    @Synchronized
    fun onlineSources(): List<OnlineSourceRow> {
        val out = ArrayList<OnlineSourceRow>()
        rawQuery("SELECT * FROM online_sources ORDER BY kind DESC, name COLLATE NOCASE", emptyArray()).use { c ->
            while (c.moveToNext()) {
                out.add(OnlineSourceRow(
                    id = c.getString(0), name = c.getString(1), kind = c.getString(2),
                    version = c.getString(3), script = c.getString(4), url = c.getString(5),
                    enabled = c.getInt(6) != 0, status = c.getString(7), updatedAt = c.getLong(8),
                ))
            }
        }
        return out
    }

    @Synchronized
    fun saveOnlineSource(row: OnlineSourceRow) {
        val cv = ContentValues().apply {
            put("id", row.id); put("name", row.name); put("kind", row.kind)
            put("version", row.version); put("script", row.script); put("url", row.url)
            put("enabled", if (row.enabled) 1 else 0); put("status", row.status)
            put("updated_at", row.updatedAt)
        }
        writableDatabase.insertWithOnConflict("online_sources", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    @Synchronized
    fun setOnlineSourceEnabled(id: String, enabled: Boolean) {
        writableDatabase.update("online_sources", ContentValues().apply { put("enabled", if (enabled) 1 else 0) }, "id=?", arrayOf(id))
    }

    @Synchronized
    fun deleteOnlineSource(id: String) {
        writableDatabase.delete("online_sources", "id=?", arrayOf(id))
    }

    // ---------------- WebDAV 账号与远程目录索引 ----------------

    data class WebDavAccount(
        val id: Long = 0,
        val name: String,
        val url: String,
        val username: String = "",
        val password: String = "",
        val enabled: Boolean = true,
        val updatedAt: Long = 0,
    )

    data class WebDavEntry(
        val accountId: Long,
        val path: String,
        val name: String,
        val isDir: Boolean,
        val sizeBytes: Long = 0,
        val modified: Long = 0,
    )

    @Synchronized
    fun webDavAccounts(): List<WebDavAccount> {
        val out = ArrayList<WebDavAccount>()
        rawQuery("SELECT * FROM webdav_accounts ORDER BY id ASC", emptyArray()).use { c ->
            while (c.moveToNext()) {
                out.add(WebDavAccount(c.getLong(0), c.getString(1), c.getString(2), c.getString(3), c.getString(4), c.getInt(5) != 0, c.getLong(6)))
            }
        }
        return out
    }

    @Synchronized
    fun saveWebDavAccount(a: WebDavAccount): Long {
        val cv = ContentValues().apply {
            put("name", a.name); put("url", a.url); put("username", a.username)
            put("password", a.password); put("enabled", if (a.enabled) 1 else 0)
            put("updated_at", System.currentTimeMillis())
        }
        return if (a.id > 0) {
            writableDatabase.update("webdav_accounts", cv, "id=?", arrayOf(a.id.toString())).toLong().let { a.id }
        } else writableDatabase.insert("webdav_accounts", null, cv)
    }

    @Synchronized
    fun deleteWebDavAccount(id: Long) {
        writableDatabase.delete("webdav_index", "account_id=?", arrayOf(id.toString()))
        writableDatabase.delete("webdav_accounts", "id=?", arrayOf(id.toString()))
    }

    @Synchronized
    fun replaceWebDavIndex(accountId: Long, entries: List<WebDavEntry>) {
        writableDatabase.beginTransaction()
        try {
            writableDatabase.delete("webdav_index", "account_id=?", arrayOf(accountId.toString()))
            val cv = ContentValues()
            entries.forEach { e ->
                cv.clear()
                cv.put("account_id", accountId)
                cv.put("path", e.path)
                cv.put("name", e.name)
                cv.put("is_dir", if (e.isDir) 1 else 0)
                cv.put("size_bytes", e.sizeBytes)
                cv.put("modified", e.modified)
                writableDatabase.insertWithOnConflict("webdav_index", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
            }
            writableDatabase.setTransactionSuccessful()
        } finally { writableDatabase.endTransaction() }
    }

    @Synchronized
    fun webDavIndex(accountId: Long): List<WebDavEntry> {
        val out = ArrayList<WebDavEntry>()
        rawQuery("SELECT account_id, path, name, is_dir, size_bytes, modified FROM webdav_index WHERE account_id=? ORDER BY is_dir DESC, path COLLATE NOCASE",
            arrayOf(accountId.toString())).use { c ->
            while (c.moveToNext()) out.add(WebDavEntry(c.getLong(0), c.getString(1), c.getString(2), c.getInt(3) != 0, c.getLong(4), c.getLong(5)))
        }
        return out
    }

    // ---------------- 账号、喜欢/不喜欢偏好与歌曲标签（全部持久化在应用本地文件夹） ----------------

    data class Account(
        val id: Long,
        val username: String,
        val displayName: String,
        val createdAt: Long = 0,
        val lastLogin: Long = 0,
    )

    /** 账号偏好默认值：喜欢加权、不喜欢压制与标签亲和度均可在账号维度持久化覆盖。 */
    private val DEFAULT_ACCOUNT_PREFS: Map<String, String> = mapOf(
        "personalization" to "1",
        "favorite_boost" to "6.0",
        "dislike_suppression" to "0.02",
        "tag_affinity_scale" to "0.6",
    )

    @Synchronized
    fun activeAccountId(): Long = getSetting("active_account_id", "0").toLongOrNull() ?: 0L

    @Synchronized
    fun activeAccount(): Account? = accounts().firstOrNull { it.id == activeAccountId() }

    @Synchronized
    fun accounts(): List<Account> {
        val out = ArrayList<Account>()
        rawQuery("SELECT id, username, display_name, created_at, last_login FROM accounts ORDER BY last_login DESC, created_at ASC", emptyArray()).use { c ->
            while (c.moveToNext()) out.add(Account(c.getLong(0), c.getString(1), c.getString(2).orEmpty(), c.getLong(3), c.getLong(4)))
        }
        return out
    }

    /** 本机注册账号：密码 PBKDF2-HMAC-SHA256 + 随机盐；注册后自动登录并载入其个人喜好。 */
    @Synchronized
    fun registerAccount(username: String, password: String, displayName: String = ""): Account {
        val name = username.trim()
        require(name.isNotEmpty()) { "用户名不能为空" }
        require(name.length <= 40) { "用户名不能超过 40 个字符" }
        require(password.length >= 4) { "密码至少 4 位" }
        require(accounts().none { it.username.equals(name, ignoreCase = true) }) { "用户名已存在" }
        val salt = newSalt()
        val now = System.currentTimeMillis()
        val cv = ContentValues().apply {
            put("username", name)
            put("display_name", displayName.trim().ifBlank { name })
            put("password_hash", hashPassword(password, salt))
            put("salt", salt)
            put("created_at", now)
            put("last_login", now)
        }
        val id = writableDatabase.insert("accounts", null, cv)
        require(id > 0) { "注册失败，请重试" }
        seedDefaultAccountPreferences(writableDatabase, id)
        switchAccount(id)
        return accounts().first { it.id == id }
    }

    /** 本机登录：校验加盐哈希后切换身份，并把「我喜欢」列表与目标账号的偏好同步。 */
    @Synchronized
    fun loginAccount(username: String, password: String): Account {
        val name = username.trim()
        var found: Account? = null
        var hash = ""
        var salt = ""
        rawQuery("SELECT id, username, display_name, password_hash, salt, created_at, last_login FROM accounts WHERE username=?", arrayOf(name)).use { c ->
            if (c.moveToNext()) {
                found = Account(c.getLong(0), c.getString(1), c.getString(2).orEmpty(), c.getLong(5), c.getLong(6))
                hash = c.getString(3).orEmpty()
                salt = c.getString(4).orEmpty()
            }
        }
        val acc = found ?: throw IllegalArgumentException("用户名或密码错误")
        val ok = MessageDigest.isEqual(hash.toByteArray(Charsets.UTF_8), hashPassword(password, salt).toByteArray(Charsets.UTF_8))
        if (!ok) throw IllegalArgumentException("用户名或密码错误")
        writableDatabase.update("accounts", ContentValues().apply { put("last_login", System.currentTimeMillis()) },
            "id=?", arrayOf(acc.id.toString()))
        switchAccount(acc.id)
        return accounts().first { it.id == acc.id }
    }

    @Synchronized
    fun logoutAccount() = switchAccount(0L)

    /** 账号切换：先落盘当前账号快照，再按目标账号的 song_preferences 重建「我喜欢」歌单。 */
    @Synchronized
    fun switchAccount(accountId: Long) {
        val target = if (accountId == 0L) 0L else (accounts().firstOrNull { it.id == accountId }?.id ?: return)
        if (activeAccountId() == target) {
            syncFavoritePlaylist(target)
            return
        }
        writeProfileSnapshot(activeAccountId())
        setSetting("active_account_id", target.toString())
        seedDefaultAccountPreferences(writableDatabase, target)
        syncFavoritePlaylist(target)
        writeProfileSnapshot(target)
    }

    /** 按账号重建内置「我喜欢」歌单，保证切换账号后视图与 song_preferences 一致。 */
    @Synchronized
    fun syncFavoritePlaylist(accountId: Long = activeAccountId()) {
        val liked = likedIds(accountId)
        writableDatabase.beginTransaction()
        try {
            writableDatabase.delete("playlist_items", "playlist_id=?", arrayOf(Playlist.FAVORITE_ID.toString()))
            val now = System.currentTimeMillis()
            liked.forEach { id ->
                writableDatabase.insertWithOnConflict("playlist_items", null, ContentValues().apply {
                    put("playlist_id", Playlist.FAVORITE_ID)
                    put("track_id", id)
                    put("position", 0)
                    put("added_at", now)
                }, SQLiteDatabase.CONFLICT_IGNORE)
            }
            writableDatabase.setTransactionSuccessful()
        } finally {
            writableDatabase.endTransaction()
        }
    }

    @Synchronized
    fun preferenceOf(trackId: Long, accountId: Long = activeAccountId()): Int {
        var p = PREF_NONE
        rawQuery("SELECT preference FROM song_preferences WHERE account_id=? AND track_id=?",
            arrayOf(accountId.toString(), trackId.toString())).use { c ->
            if (c.moveToNext()) p = c.getInt(0)
        }
        return when {
            p > 0 -> PREF_LIKE
            p < 0 -> PREF_DISLIKE
            else -> PREF_NONE
        }
    }

    @Synchronized
    fun likedIds(accountId: Long = activeAccountId()): Set<Long> = idsByPreference(accountId, PREF_LIKE)

    @Synchronized
    fun dislikedIds(accountId: Long = activeAccountId()): Set<Long> = idsByPreference(accountId, PREF_DISLIKE)

    private fun idsByPreference(accountId: Long, pref: Int): Set<Long> {
        val out = HashSet<Long>()
        rawQuery("SELECT track_id FROM song_preferences WHERE account_id=? AND preference=?",
            arrayOf(accountId.toString(), pref.toString())).use { c ->
            while (c.moveToNext()) out.add(c.getLong(0))
        }
        return out
    }

    /**
     * 写入当前账号对单曲的偏好：1=喜欢，-1=不喜欢，0=无偏好。
     * 同步更新「我喜欢」歌单、标签亲和度与本地偏好快照；喜欢与不喜欢互斥。
     */
    @Synchronized
    fun setPreference(trackId: Long, preference: Int, accountId: Long = activeAccountId()): Boolean {
        val pref = when {
            preference > 0 -> PREF_LIKE
            preference < 0 -> PREF_DISLIKE
            else -> PREF_NONE
        }
        val old = preferenceOf(trackId, accountId)
        if (old == pref) return false
        val cv = ContentValues().apply {
            put("account_id", accountId)
            put("track_id", trackId)
            put("preference", pref)
            put("updated_at", System.currentTimeMillis())
        }
        writableDatabase.insertWithOnConflict("song_preferences", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
        if (accountId == activeAccountId()) {
            if (pref == PREF_LIKE) {
                writableDatabase.insertWithOnConflict("playlist_items", null, ContentValues().apply {
                    put("playlist_id", Playlist.FAVORITE_ID)
                    put("track_id", trackId)
                    put("position", 0)
                    put("added_at", System.currentTimeMillis())
                }, SQLiteDatabase.CONFLICT_IGNORE)
            } else {
                writableDatabase.delete("playlist_items", "playlist_id=? AND track_id=?",
                    arrayOf(Playlist.FAVORITE_ID.toString(), trackId.toString()))
            }
            adjustTagAffinity(accountId, trackId, old, pref)
            writeProfileSnapshot(accountId)
        }
        return true
    }

    @Synchronized
    fun getAccountPreference(key: String, default: String, accountId: Long = activeAccountId()): String {
        var out = default
        rawQuery("SELECT value FROM account_preferences WHERE account_id=? AND key=?",
            arrayOf(accountId.toString(), key)).use { c ->
            if (c.moveToNext()) out = c.getString(0)
        }
        return out
    }

    @Synchronized
    fun setAccountPreference(key: String, value: String, accountId: Long = activeAccountId()) {
        setAccountPreferenceInternal(accountId, key, value)
        writeProfileSnapshot(accountId)
    }

    private fun setAccountPreferenceInternal(accountId: Long, key: String, value: String) {
        val cv = ContentValues().apply {
            put("account_id", accountId)
            put("key", key)
            put("value", value)
        }
        writableDatabase.insertWithOnConflict("account_preferences", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    @Synchronized
    fun tagWeights(accountId: Long = activeAccountId()): Map<String, Double> {
        val out = HashMap<String, Double>()
        rawQuery("SELECT key, value FROM account_preferences WHERE account_id=? AND key LIKE 'tag_weight:%'",
            arrayOf(accountId.toString())).use { c ->
            while (c.moveToNext()) {
                val tag = c.getString(0).removePrefix("tag_weight:")
                out[tag] = c.getString(1).toDoubleOrNull() ?: 0.0
            }
        }
        return out
    }

    /** 偏好变更时按该曲目的标签自动增减账号标签亲和度，供随机与推荐加权使用。 */
    private fun adjustTagAffinity(accountId: Long, trackId: Long, old: Int, now: Int) {
        val delta = when {
            old == PREF_LIKE && now != PREF_LIKE -> -1.0
            old != PREF_LIKE && now == PREF_LIKE -> 1.0
            old == PREF_DISLIKE && now != PREF_DISLIKE -> 1.0
            old != PREF_DISLIKE && now == PREF_DISLIKE -> -1.0
            else -> return
        }
        ensureTrackTags(trackId).forEach { tag ->
            val key = "tag_weight:$tag"
            val current = getAccountPreference(key, "0", accountId).toDoubleOrNull() ?: 0.0
            setAccountPreferenceInternal(accountId, key, (current + delta).coerceIn(-6.0, 8.0).toString())
        }
    }

    /** 账号偏好本地文件：应用私有 filesDir/account/，重启后可直接读取校验。 */
    @Synchronized
    fun profileSnapshotFile(accountId: Long = activeAccountId()): File =
        File(File(appContext.filesDir, "account"), if (accountId == 0L) "profile_guest.json" else "profile_$accountId.json")

    @Synchronized
    fun writeProfileSnapshot(accountId: Long = activeAccountId()) {
        val json = JSONObject().apply {
            put("account_id", accountId)
            put("updated_at", System.currentTimeMillis())
            put("likes", JSONArray(likedIds(accountId).sorted()))
            put("dislikes", JSONArray(dislikedIds(accountId).sorted()))
            val weights = JSONObject()
            tagWeights(accountId).forEach { (k, v) -> weights.put(k, v) }
            put("tag_weights", weights)
            val prefs = JSONObject()
            DEFAULT_ACCOUNT_PREFS.forEach { (k, v) -> prefs.put(k, getAccountPreference(k, v, accountId)) }
            put("preferences", prefs)
        }
        val text = json.toString(2)
        val file = profileSnapshotFile(accountId)
        file.parentFile?.mkdirs()
        file.writeText(text, Charsets.UTF_8)
        File(file.parentFile, "profile.json").writeText(text, Charsets.UTF_8)
    }

    @Synchronized
    fun readProfileSnapshot(accountId: Long = activeAccountId()): JSONObject? =
        runCatching { JSONObject(profileSnapshotFile(accountId).readText(Charsets.UTF_8)) }.getOrNull()

    /** 从标题/歌手/专辑/文件夹/来源自动推断歌曲标签，新曲目入库与 schema 升级时均会补全。 */
    fun inferTags(track: Track): List<String> {
        val out = LinkedHashSet<String>()
        if (track.artist.isNotBlank()) out += "歌手:${track.artist.trim()}"
        if (track.album.isNotBlank()) out += "专辑:${track.album.trim()}"
        val corpus = listOf(track.title, track.album, track.artist, track.folder)
            .joinToString(" ").lowercase(Locale.ROOT)
        GENRE_KEYWORDS.forEach { (tag, keys) -> if (keys.any { corpus.contains(it) }) out += tag }
        out += when (track.source) {
            Track.SOURCE_ONLINE -> "在线音乐"
            Track.SOURCE_WEBDAV -> "WebDAV"
            Track.SOURCE_IMPORTED -> "导入音乐"
            else -> "本地音乐"
        }
        val folderName = track.folder.trim().trimEnd('/', '\\').substringAfterLast('/').substringAfterLast('\\')
        if (folderName.isNotBlank() && !folderName.equals("Music", ignoreCase = true)) out += "文件夹:$folderName"
        return out.take(8)
    }

    private fun storeInferredTags(db: SQLiteDatabase, trackId: Long, track: Track) {
        inferTags(track).forEach { tag ->
            db.insertWithOnConflict("track_tags", null, ContentValues().apply {
                put("track_id", trackId)
                put("tag", tag)
            }, SQLiteDatabase.CONFLICT_IGNORE)
        }
    }

    @Synchronized
    fun ensureTrackTags(trackId: Long): List<String> {
        val existing = tagsOfTrack(trackId)
        if (existing.isNotEmpty()) return existing
        val track = getTrack(trackId) ?: return emptyList()
        storeInferredTags(writableDatabase, trackId, track)
        return tagsOfTrack(trackId)
    }

    @Synchronized
    fun tagsOfTrack(trackId: Long): List<String> {
        val out = ArrayList<String>()
        rawQuery("SELECT tag FROM track_tags WHERE track_id=? ORDER BY tag COLLATE NOCASE", arrayOf(trackId.toString())).use { c ->
            while (c.moveToNext()) out.add(c.getString(0))
        }
        return out
    }

    @Synchronized
    fun addTrackTag(trackId: Long, tag: String) {
        val clean = tag.trim().take(24)
        if (clean.isEmpty()) return
        ensureTrackTags(trackId)
        writableDatabase.insertWithOnConflict("track_tags", null, ContentValues().apply {
            put("track_id", trackId)
            put("tag", clean)
        }, SQLiteDatabase.CONFLICT_IGNORE)
    }

    @Synchronized
    fun removeTrackTag(trackId: Long, tag: String) {
        writableDatabase.delete("track_tags", "track_id=? AND tag=?", arrayOf(trackId.toString(), tag))
    }

    @Synchronized
    fun allTags(): List<Pair<String, Int>> {
        val out = ArrayList<Pair<String, Int>>()
        rawQuery("SELECT tag, COUNT(*) FROM track_tags GROUP BY tag ORDER BY COUNT(*) DESC, tag COLLATE NOCASE", emptyArray()).use { c ->
            while (c.moveToNext()) out.add(c.getString(0) to c.getInt(1))
        }
        return out
    }

    @Synchronized
    fun tracksWithTag(tag: String): List<Long> {
        val out = ArrayList<Long>()
        rawQuery("SELECT track_id FROM track_tags WHERE tag=?", arrayOf(tag)).use { c ->
            while (c.moveToNext()) out.add(c.getLong(0))
        }
        return out
    }

    private fun seedDefaultAccountPreferences(db: SQLiteDatabase, accountId: Long) {
        DEFAULT_ACCOUNT_PREFS.forEach { (k, v) ->
            db.insertWithOnConflict("account_preferences", null, ContentValues().apply {
                put("account_id", accountId)
                put("key", k)
                put("value", v)
            }, SQLiteDatabase.CONFLICT_IGNORE)
        }
    }

    private fun newSalt(): String = BigInteger(64, SecureRandom()).toString(16)

    private fun hashPassword(password: String, salt: String): String {
        val spec = PBEKeySpec(password.toCharArray(), salt.toByteArray(Charsets.UTF_8), 20_000, 256)
        val bytes = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
        return bytes.joinToString("") { "%02x".format(it) }
    }

    companion object {
        private const val DB_NAME = "gusi_local.db"
        private const val DB_VERSION = 5
        const val PREF_NONE = 0
        const val PREF_LIKE = 1
        const val PREF_DISLIKE = -1
        val DEFAULT_PREF_KEYS: List<String> get() = listOf("personalization", "favorite_boost", "dislike_suppression", "tag_affinity_scale")
        private val GENRE_KEYWORDS: Map<String, List<String>> = linkedMapOf(
            "流行" to listOf("流行", "pop"),
            "摇滚" to listOf("摇滚", "rock"),
            "民谣" to listOf("民谣", "folk"),
            "古典" to listOf("古典", "classical", "钢琴", "violin", "交响"),
            "电子" to listOf("电子", "electronic", "edm", "dj", "电音"),
            "说唱" to listOf("说唱", "rap", "hiphop", "hip-hop"),
            "古风" to listOf("古风", "国风", "中国风"),
            "爵士" to listOf("爵士", "jazz"),
            "蓝调" to listOf("蓝调", "blues"),
            "轻音乐" to listOf("轻音乐", "纯音乐", "ambient", "newage"),
            "动漫" to listOf("动漫", "acg", "二次元", "ost"),
            "抒情" to listOf("抒情", "ballad", "情歌"),
        )
    }
}
