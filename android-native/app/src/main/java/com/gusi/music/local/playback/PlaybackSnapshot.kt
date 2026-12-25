package com.gusi.music.local.playback

import com.gusi.music.local.model.PlayMode

data class PlaybackSnapshot(
    val trackId: Long = -1,
    val title: String = "",
    val artist: String = "",
    val album: String = "",
    val uri: String = "",
    val lyricsPath: String? = null,
    val playing: Boolean = false,
    val positionMs: Long = 0,
    val durationMs: Long = 0,
    val mode: PlayMode = PlayMode.SEQUENTIAL,
    val queueSize: Int = 0,
    val queueIndex: Int = -1,
    val rate: Float = 1f,
    val pic: String = "",
    val lyricText: String = "",
    val source: String = "",
) {
    val hasTrack: Boolean get() = trackId > 0
}
