package com.gusi.music.local.ui

import android.os.Bundle
import android.view.View
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.recyclerview.widget.LinearLayoutManager
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.databinding.ActivityDetailBinding
import com.gusi.music.local.library.BatchOps
import com.gusi.music.local.model.Playlist
import com.gusi.music.local.model.Track
import com.gusi.music.local.playback.PlaybackManager

class DetailActivity : AppCompatActivity() {

    private lateinit var b: ActivityDetailBinding
    private var tracks = emptyList<Track>()
    private var adapter: TrackAdapter? = null
    private var baseSub = "本地曲库"
    private var sourcePlaylistId = -1L
    private val selection = SelectionManager { enabled, ids -> renderSelection(enabled, ids) }

    private fun resolveSourcePlaylistId(type: String, playlistId: Long): Long = when {
        type == "playlist" && playlistId > 0 -> playlistId
        type == "favorite" -> Playlist.FAVORITE_ID
        else -> -1L
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        Skin.apply(this)
        super.onCreate(savedInstanceState)
        Fullscreen.apply(this)
        b = ActivityDetailBinding.inflate(layoutInflater)
        setContentView(b.root)
        Motion.pageEnter(b.root)
        val type = intent.getStringExtra("type").orEmpty()
        val key = intent.getStringExtra("key").orEmpty()
        val playlistId = intent.getLongExtra("playlist_id", -1)

        b.detailBack.setOnClickListener { if (selection.selectionEnabled) selection.exit() else finish() }
        b.detailTitle.text = key.ifBlank {
            when (type) {
                "favorite" -> getString(R.string.my_favorite)
                "recent" -> getString(R.string.recent_played)
                "trash" -> getString(R.string.trash)
                else -> "曲目列表"
            }
        }
        baseSub = when (type) {
            "playlist" -> "自建歌单"
            "album" -> "专辑"
            "artist" -> "歌手"
            "folder" -> "本地目录"
            "trash" -> "仅移除曲库记录，不删除设备音频文件"
            else -> "本地曲库"
        }
        if (type == "trash") {
            b.detailPlayAll.text = "清空回收站"
            b.detailPlayAll.setOnClickListener {
                AlertDialog.Builder(this)
                    .setTitle("清空回收站？")
                    .setMessage("将彻底移除这些曲库记录，设备上的音频文件不受影响。")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("清空") { _, _ -> App.db.emptyTrash(); load(type, key, playlistId) }
                    .show()
            }
        } else {
            b.detailPlayAll.setOnClickListener {
                if (tracks.isEmpty()) {
                    Ui.toast(this, "暂无可播放曲目")
                } else {
                    PlaybackManager.setQueue(tracks.map { it.id }, 0)
                }
            }
        }
        b.detailDownloadAll.setOnClickListener { showBatchProgressDialog(this, tracks) }
        b.detailSelect.setOnClickListener { selection.enter() }
        b.detailSelectAll.setOnClickListener {
            if (selection.selectedIds.size == tracks.size && tracks.isNotEmpty()) selection.clear()
            else selection.selectAll(tracks.map { it.id })
        }
        b.detailSelectCancel.setOnClickListener { selection.exit() }
        b.detailBatchDownload.setOnClickListener {
            val picked = selectedTracks()
            if (picked.isEmpty()) return@setOnClickListener
            showBatchProgressDialog(this, picked)
        }
        b.detailBatchFavorite.setOnClickListener {
            val picked = selectedTracks()
            val favIds = App.db.favoriteIds()
            val act = if (picked.isNotEmpty() && picked.all { it.id in favIds })
                BatchOps.Action.FAVORITE_REMOVE else BatchOps.Action.FAVORITE_ADD
            val n = BatchOps.apply(App.db, act, picked, favIds)
            Ui.toast(this, if (act == BatchOps.Action.FAVORITE_ADD) "已加入我喜欢 $n 首" else "已取消喜欢 $n 首")
            selection.exit()
            load(type, key, playlistId)
        }
        b.detailBatchPlaylist.setOnClickListener {
            val picked = selectedTracks()
            val playlists = App.db.playlists().filter { !it.builtIn }
            if (playlists.isEmpty()) {
                Ui.toast(this, "请先在「音乐库 → 我创建的歌单」新建一个歌单")
                return@setOnClickListener
            }
            val reload = { selection.exit(); load(type, key, playlistId) }
            if (sourcePlaylistId <= 0) {
                Ui.actionSheet(this, "加入歌单", playlists.map { it.name }) { idx ->
                    BatchOps.apply(App.db, BatchOps.Action.ADD_TO_PLAYLIST, picked, App.db.favoriteIds(), playlists[idx].id)
                    Ui.toast(this, "已加入「${playlists[idx].name}」")
                    reload()
                }
            } else {
                val targets = playlists.filter { it.id != sourcePlaylistId }
                val options = mutableListOf("移到其他歌单…")
                if (sourcePlaylistId != Playlist.FAVORITE_ID) options += "从本歌单移除"
                Ui.actionSheet(this, "歌单转移", options) { which ->
                    if (which == 0) {
                        if (targets.isEmpty()) Ui.toast(this, "请先新建一个其他歌单")
                        else Ui.actionSheet(this, "移到其他歌单", targets.map { it.name }) { p ->
                            val n = App.db.moveTracksBetweenPlaylists(sourcePlaylistId, targets[p].id, picked.map { it.id })
                            Ui.toast(this, if (n > 0) "已移到「${targets[p].name}」$n 首" else "所选曲目不在当前歌单中")
                            reload()
                        }
                    } else {
                        val n = BatchOps.apply(App.db, BatchOps.Action.REMOVE_FROM_PLAYLIST, picked,
                            sourcePlaylistId = sourcePlaylistId)
                        Ui.toast(this, "已从本歌单移除 $n 首")
                        reload()
                    }
                }
            }
        }
        b.detailBatchQueue.setOnClickListener {
            val picked = selectedTracks()
            if (picked.isEmpty()) return@setOnClickListener
            PlaybackManager.appendToQueue(picked.map { it.id })
            Ui.toast(this, "已加入播放队列 ${picked.size} 首")
            selection.exit()
        }
        b.detailBatchMore.setOnClickListener {
            val picked = selectedTracks()
            if (picked.isEmpty()) return@setOnClickListener
            Ui.batchActions(this, picked, {
                selection.exit()
                load(type, key, playlistId)
            }, sourcePlaylistId)
        }
        b.detailList.layoutManager = LinearLayoutManager(this)
        load(type, key, playlistId)
    }

    override fun onResume() {
        super.onResume()
        val type = intent.getStringExtra("type").orEmpty()
        load(type, intent.getStringExtra("key").orEmpty(), intent.getLongExtra("playlist_id", -1))
    }

    private fun selectedTracks(): List<Track> = tracks.filter { it.id in selection.selectedIds }

    private fun load(type: String, key: String, playlistId: Long) {
        sourcePlaylistId = resolveSourcePlaylistId(type, playlistId)
        b.detailBatchPlaylist.text = if (sourcePlaylistId > 0) "移出/转移" else "加入歌单"
        tracks = when (type) {
            "album" -> App.db.allTracks().filter { it.displayAlbum == key }
            "artist" -> App.db.allTracks().filter { it.displayArtist == key }
            "folder" -> App.db.allTracks().filter { it.folder.ifBlank { "未知目录" } == key }
            "playlist" -> if (playlistId > 0) App.db.tracksOfPlaylist(playlistId) else emptyList()
            "favorite" -> App.db.tracksOfPlaylist(Playlist.FAVORITE_ID)
            "recent" -> App.db.recentTracks(200)
            "trash" -> App.db.allTracks(true).filter { it.deleted }
            else -> emptyList()
        }
        b.detailSub.text = "$baseSub · ${tracks.size} 首"
        b.detailDownloadAll.visibility = if (BatchOps.downloadable(tracks).isNotEmpty()) View.VISIBLE else View.GONE
        adapter = TrackAdapter(tracks, { i ->
            if (type == "trash") {
                App.db.setDeleted(listOf(tracks[i].id), false)
                Ui.toast(this, "已恢复到曲库")
                load(type, key, playlistId)
            } else {
                val ids = tracks.map { it.id }
                PlaybackManager.playTrack(tracks[i].id, ids)
            }
        }, { i -> Ui.trackMenu(this, tracks[i], b.detailList.anchorAt(i),
            onMultiSelect = { selection.enter(tracks[i].id) },
            sourcePlaylistId = sourcePlaylistId) { load(type, key, playlistId) } }, selection)
        b.detailList.adapter = adapter
        renderSelection(selection.selectionEnabled, selection.selectedIds)
    }

    private fun renderSelection(enabled: Boolean, selected: Set<Long>) {
        b.detailNormalActions.visibility = if (enabled) View.GONE else View.VISIBLE
        b.detailSelectActions.visibility = if (enabled) View.VISIBLE else View.GONE
        b.detailBatchBar.visibility = if (enabled) View.VISIBLE else View.GONE
        b.detailSelectCount.text = "已选 ${selected.size} 首"
        b.detailSelectAll.text = if (tracks.isNotEmpty() && selected.size == tracks.size) "取消全选" else "全选"
        adapter?.notifySelectionChanged()
    }
}
