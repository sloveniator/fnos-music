package com.gusi.music.local.library

import com.gusi.music.local.db.Database
import com.gusi.music.local.model.Playlist
import com.gusi.music.local.model.Track
import com.gusi.music.local.playback.PlaybackService
import com.gusi.music.local.ui.emptyTrashFor
import java.io.File

/** 批量管理动作的纯逻辑集合与数据库执行，供列表多选与批量菜单共用。 */
object BatchOps {

    enum class Action {
        DOWNLOAD, FAVORITE_ADD, FAVORITE_REMOVE, ADD_TO_PLAYLIST,
        REMOVE_FROM_PLAYLIST, MOVE_TO_PLAYLIST,
        APPEND_QUEUE, TRASH, RESTORE, PURGE,
    }

    /** 仅在线 pending:// 曲目可解析直链下载。 */
    fun downloadable(tracks: List<Track>): List<Track> =
        tracks.filter { !it.deleted && it.uri.startsWith(PlaybackService.PENDING_SCHEME, true) }

    fun isLocalFile(track: Track): Boolean {
        val uri = track.effectiveUri
        return uri.startsWith("content://", true) || File(uri.removePrefix("file://")).isFile
    }

    fun active(tracks: List<Track>): List<Track> = tracks.filter { !it.deleted }
    fun trashed(tracks: List<Track>): List<Track> = tracks.filter { it.deleted }

    /** 按当前选择集合推导真正可用的动作；sourcePlaylistId 为当前歌单时开放移出/转移。 */
    fun availableActions(
        tracks: List<Track>,
        favoriteIds: Set<Long> = emptySet(),
        sourcePlaylistId: Long = -1L,
    ): List<Action> {
        val active = active(tracks)
        val trashed = trashed(tracks)
        val out = ArrayList<Action>()
        if (active.isNotEmpty()) {
            if (downloadable(active).isNotEmpty()) out += Action.DOWNLOAD
            out += if (active.all { it.id in favoriteIds }) Action.FAVORITE_REMOVE else Action.FAVORITE_ADD
            out += Action.ADD_TO_PLAYLIST
            if (sourcePlaylistId > 0) {
                if (sourcePlaylistId != Playlist.FAVORITE_ID) out += Action.REMOVE_FROM_PLAYLIST
                out += Action.MOVE_TO_PLAYLIST
            }
            out += Action.APPEND_QUEUE
            if (active.any { isLocalFile(it) }) out += Action.TRASH
        }
        if (trashed.isNotEmpty()) {
            out += Action.RESTORE
            out += Action.PURGE
        }
        return out
    }

    /** 执行非下载的批量动作，返回实际影响的曲目数。 */
    fun apply(
        db: Database,
        action: Action,
        tracks: List<Track>,
        favoriteIds: Set<Long> = emptySet(),
        playlistId: Long = -1L,
        sourcePlaylistId: Long = -1L,
    ): Int = when (action) {
        Action.FAVORITE_ADD -> {
            val ids = active(tracks).map { it.id }
            db.setFavorite(ids, true)
            ids.size
        }
        Action.FAVORITE_REMOVE -> {
            val ids = active(tracks).filter { it.id in favoriteIds }.map { it.id }
            db.setFavorite(ids, false)
            ids.size
        }
        Action.ADD_TO_PLAYLIST -> {
            if (playlistId <= 0) 0 else {
                val ids = active(tracks).map { it.id }
                db.addToPlaylist(playlistId, ids)
                ids.size
            }
        }
        Action.REMOVE_FROM_PLAYLIST -> {
            if (sourcePlaylistId <= 0) 0 else {
                val ids = active(tracks).map { it.id }
                db.removeFromPlaylist(sourcePlaylistId, ids)
                ids.size
            }
        }
        Action.MOVE_TO_PLAYLIST -> {
            if (sourcePlaylistId <= 0 || playlistId <= 0 || sourcePlaylistId == playlistId) 0
            else db.moveTracksBetweenPlaylists(sourcePlaylistId, playlistId, active(tracks).map { it.id })
        }
        Action.TRASH -> {
            val ids = active(tracks).filter { isLocalFile(it) }.map { it.id }
            db.setDeleted(ids, true)
            ids.size
        }
        Action.RESTORE -> {
            val ids = trashed(tracks).map { it.id }
            db.setDeleted(ids, false)
            ids.size
        }
        Action.PURGE -> {
            val ids = trashed(tracks).map { it.id }
            db.emptyTrashFor(ids)
            ids.size
        }
        Action.DOWNLOAD, Action.APPEND_QUEUE -> 0
    }
}
