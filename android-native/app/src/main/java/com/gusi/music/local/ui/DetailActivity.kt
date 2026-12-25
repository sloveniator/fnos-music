package com.gusi.music.local.ui

import android.os.Bundle
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.recyclerview.widget.LinearLayoutManager
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.databinding.ActivityDetailBinding
import com.gusi.music.local.model.Playlist
import com.gusi.music.local.model.Track
import com.gusi.music.local.playback.PlaybackManager
import kotlin.concurrent.thread

class DetailActivity : AppCompatActivity() {

    private lateinit var b: ActivityDetailBinding
    private var tracks = emptyList<Track>()
    private var adapter: TrackAdapter? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Fullscreen.apply(this)
        b = ActivityDetailBinding.inflate(layoutInflater)
        setContentView(b.root)
        val type = intent.getStringExtra("type").orEmpty()
        val key = intent.getStringExtra("key").orEmpty()
        val playlistId = intent.getLongExtra("playlist_id", -1)

        b.detailBack.setOnClickListener { finish() }
        b.detailTitle.text = key.ifBlank {
            when (type) {
                "favorite" -> getString(R.string.my_favorite)
                "recent" -> getString(R.string.recent_played)
                "trash" -> getString(R.string.trash)
                else -> "曲目列表"
            }
        }
        b.detailSub.text = when (type) {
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
        b.detailList.layoutManager = LinearLayoutManager(this)
        load(type, key, playlistId)
    }

    override fun onResume() {
        super.onResume()
        val type = intent.getStringExtra("type").orEmpty()
        load(type, intent.getStringExtra("key").orEmpty(), intent.getLongExtra("playlist_id", -1))
    }

    private fun load(type: String, key: String, playlistId: Long) {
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
        b.detailSub.text = "${b.detailSub.text} · ${tracks.size} 首"
        adapter = TrackAdapter(tracks, { i ->
            if (type == "trash") {
                App.db.setDeleted(listOf(tracks[i].id), false)
                Ui.toast(this, "已恢复到曲库")
                load(type, key, playlistId)
            } else {
                val ids = tracks.map { it.id }
                PlaybackManager.playTrack(tracks[i].id, ids)
            }
        }, { i -> Ui.trackMenu(this, tracks[i], b.detailList.anchorAt(i)) { load(type, key, playlistId) } })
        b.detailList.adapter = adapter
    }
}
