package com.gusi.music.local.model

/** 曲目身份与播放地址：uri 为稳定唯一标识（本地 content://、file:// 或在线 pending://），playUrl 为易变在线直链。 */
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
    /** 在线曲目惰性解析出的可播直链；与稳定身份 uri 分离，避免回填破坏唯一约束 */
    val playUrl: String = "",
) {
    val effectiveUri: String get() = playUrl.ifBlank { uri }
    val displayTitle: String get() = title.ifBlank { uri.substringAfterLast('/') }
    val displayArtist: String get() = artist.ifBlank { "未知歌手" }
    val displayAlbum: String get() = album.ifBlank { "未知专辑" }
    val isRemote: Boolean get() = effectiveUri.startsWith("http://", true) || effectiveUri.startsWith("https://", true)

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

/** 逐字时间（第十一轮）：startMs/endMs 为歌内绝对毫秒，offset/length 定位行内字符。 */
data class LyricWord(val startMs: Long, val endMs: Long, val offset: Int, val length: Int)

data class LyricLine(val timeMs: Long, val text: String, val words: List<LyricWord> = emptyList())

data class LibraryStats(
    val trackCount: Int = 0,
    val playlistCount: Int = 0,
    val trashCount: Int = 0,
    val totalBytes: Long = 0,
)

/** 播放模式单钮四态循环（第二十三轮推翻第九轮随机/循环两钮拆分，用户定版）：
 *  点击循环顺序与网易云惯例一致：列表循环→随机播放→单曲循环→顺序播放（播完停）。 */
enum class PlayMode(val label: String) {
    SEQUENTIAL("顺序播放"),
    LOOP_ALL("列表循环"),
    LOOP_ONE("单曲循环"),
    SHUFFLE("随机播放");

    fun next(): PlayMode = when (this) {
        LOOP_ALL -> SHUFFLE
        SHUFFLE -> LOOP_ONE
        LOOP_ONE -> SEQUENTIAL
        SEQUENTIAL -> LOOP_ALL
    }
}
