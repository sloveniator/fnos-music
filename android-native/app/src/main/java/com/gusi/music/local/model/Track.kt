package com.gusi.music.local.model

/** 设备本地曲目：uri 为可直接交给 MediaPlayer 的 content:// 或 file:// 地址。 */
data class Track(
    val id: Long = 0,
    val uri: String,
    val title: String,
    val artist: String,
    val album: String,
    val durationMs: Long = 0,
    val sizeBytes: Long = 0,
    val folder: String = "",
    val lyricsPath: String? = null,
    val source: String = SOURCE_MEDIASTORE,
    val addedAt: Long = 0,
    val deleted: Boolean = false,
    val playPos: Long = 0,
    val playCount: Int = 0,
    val lastPlayed: Long = 0,
    val pic: String = "",
    val sourceKey: String = "",
    val rate: Float = 1f,
    val lyricText: String = "",
    /** 播放所需的附加 HTTP 头（JSON 数组 [[name,value],...]），如 WebDAV Basic 鉴权 / 在线 Referer */
    val headers: String = "",
) {
    val displayTitle: String get() = title.ifBlank { uri.substringAfterLast('/') }
    val displayArtist: String get() = artist.ifBlank { "未知歌手" }
    val displayAlbum: String get() = album.ifBlank { "未知专辑" }
    val isRemote: Boolean get() = uri.startsWith("http://", true) || uri.startsWith("https://", true)

    companion object {
        const val SOURCE_MEDIASTORE = "mediastore"
        const val SOURCE_IMPORTED = "imported"
        const val SOURCE_ONLINE = "online"
        const val SOURCE_WEBDAV = "webdav"
    }
}

data class Playlist(
    val id: Long = 0,
    val name: String,
    val builtIn: Boolean = false,
    val createdAt: Long = 0,
) {
    companion object {
        const val FAVORITE_ID = 1L
        const val FAVORITE_NAME = "我喜欢"
    }
}

data class LyricLine(val timeMs: Long, val text: String)

data class LibraryStats(
    val trackCount: Int = 0,
    val playlistCount: Int = 0,
    val trashCount: Int = 0,
    val totalBytes: Long = 0,
)

/** 播放模式，与当前 Web 端「顺序 / 单曲 / 随机」对齐。 */
enum class PlayMode(val label: String) {
    SEQUENTIAL("顺序播放"),
    LOOP_ONE("单曲循环"),
    SHUFFLE("随机播放");

    fun next(): PlayMode = values()[(ordinal + 1) % values().size]
}
