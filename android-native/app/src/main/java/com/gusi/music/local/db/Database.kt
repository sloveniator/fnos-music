package com.gusi.music.local.db

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.gusi.music.local.model.LibraryStats
import com.gusi.music.local.model.Playlist
import com.gusi.music.local.model.Track

/** 本地曲库唯一真相：曲目、歌单、收藏、最近播放、回收站与设置全部落在本机 SQLite。 */
class Database(context: Context) : SQLiteOpenHelper(context, DB_NAME, null, DB_VERSION) {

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
                headers TEXT NOT NULL DEFAULT ''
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
        val fav = ContentValues().apply {
            put("id", Playlist.FAVORITE_ID)
            put("name", Playlist.FAVORITE_NAME)
            put("built_in", 1)
            put("created_at", System.currentTimeMillis())
        }
        db.insert("playlists", null, fav)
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
    }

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
            }
            writableDatabase.setTransactionSuccessful()
        } finally {
            writableDatabase.endTransaction()
        }
        return inserted to updated
    }

    @Synchronized
    fun allTracks(includeDeleted: Boolean = false): List<Track> {
        val sql = "SELECT * FROM tracks" + (if (includeDeleted) "" else " WHERE deleted=0") + " ORDER BY title COLLATE NOCASE, artist COLLATE NOCASE"
        return queryTracks(sql, emptyArray())
    }

    @Synchronized
    fun getTrack(id: Long): Track? = queryTracks("SELECT * FROM tracks WHERE id=?", arrayOf(id.toString())).firstOrNull()

    /** 惰性解析完成后就地回填直链/请求头/歌词，不重复插曲或丢失播放历史。 */
    @Synchronized
    fun updateOnlinePlayUrl(trackId: Long, uri: String, headers: String, lyricText: String = "") {
        val cv = ContentValues().apply {
            put("uri", uri)
            put("headers", headers)
            put("lyric_text", lyricText)
        }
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
        if (isFavorite(trackId)) {
            writableDatabase.delete("playlist_items", "playlist_id=? AND track_id=?", arrayOf(Playlist.FAVORITE_ID.toString(), trackId.toString()))
            return false
        }
        val cv = ContentValues().apply {
            put("playlist_id", Playlist.FAVORITE_ID)
            put("track_id", trackId)
            put("position", 0)
            put("added_at", System.currentTimeMillis())
        }
        writableDatabase.insert("playlist_items", null, cv)
        return true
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
    fun tracksOfPlaylist(playlistId: Long): List<Track> {
        val sql = """
            SELECT t.* FROM tracks t INNER JOIN playlist_items pi ON pi.track_id=t.id
            WHERE pi.playlist_id=? AND t.deleted=0 ORDER BY pi.added_at DESC, t.title COLLATE NOCASE
        """.trimIndent()
        return queryTracks(sql, arrayOf(playlistId.toString()))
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
        rawQuery("SELECT COUNT(*), COALESCE(SUM(size_bytes),0), COALESCE(SUM(deleted),0) FROM tracks", emptyArray()).use { c ->
            if (c.moveToNext()) {
                tracks = c.getInt(0)
                bytes = c.getLong(1)
                trash = c.getInt(2)
            }
        }
        var playlists = 0
        rawQuery("SELECT COUNT(*) FROM playlists", emptyArray()).use { c ->
            if (c.moveToNext()) playlists = c.getInt(0)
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

    companion object {
        private const val DB_NAME = "gusi_local.db"
        private const val DB_VERSION = 2
    }
}
