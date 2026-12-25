package com.gusi.music.local.ui

import android.net.Uri
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.databinding.ActivityPlayerBinding
import com.gusi.music.local.library.LyricParser
import com.gusi.music.local.model.LyricLine
import com.gusi.music.local.model.PlayMode
import com.gusi.music.local.playback.PlaybackManager
import com.gusi.music.local.playback.PlaybackSnapshot
import com.gusi.music.local.util.CoverLoader
import java.io.File

class PlayerActivity : AppCompatActivity() {

    private lateinit var b: ActivityPlayerBinding
    private var lyrics = emptyList<LyricLine>()
    private var lyricIndex = -1
    private var currentTrackId = -1L
    private var seeking = false

    private val lyricAdapter = object : RecyclerView.Adapter<LyricVH>() {
        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): LyricVH =
            LyricVH(LayoutInflater.from(parent.context).inflate(R.layout.item_lyric, parent, false))

        override fun onBindViewHolder(holder: LyricVH, position: Int) {
            val active = position == lyricIndex
            holder.text.text = lyrics[position].text
            holder.text.setTextColor(getColor(if (active) R.color.accent else R.color.muted))
            holder.text.textSize = if (active) 17f else 14f
        }

        override fun getItemCount(): Int = lyrics.size
    }

    class LyricVH(val view: View) : RecyclerView.ViewHolder(view) {
        val text: TextView = view.findViewById(R.id.lyric_text)
    }

    private val listener: (PlaybackSnapshot) -> Unit = { s -> runOnUiThread { render(s) } }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Fullscreen.apply(this)
        b = ActivityPlayerBinding.inflate(layoutInflater)
        setContentView(b.root)
        b.playerBack.setOnClickListener { finish() }
        b.playerPlay.setOnClickListener { PlaybackManager.playPause() }
        b.playerPrev.setOnClickListener { PlaybackManager.prev() }
        b.playerNext.setOnClickListener { PlaybackManager.next() }
        b.playerMode.setOnClickListener {
            val s = PlaybackManager.snapshot()
            val next = s.mode.next()
            PlaybackManager.setMode(next)
            Ui.toast(this, next.label)
        }
        b.playerFav.setOnClickListener {
            val s = PlaybackManager.snapshot()
            if (s.hasTrack) {
                val added = App.db.toggleFavorite(s.trackId)
                Ui.toast(this, if (added) "已加入我喜欢" else "已取消喜欢")
                render(s)
            }
        }
        b.playerQueue.setOnClickListener { showQueue() }
        b.playerSeek.setOnSeekBarChangeListener(object : android.widget.SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(seekBar: android.widget.SeekBar?, progress: Int, fromUser: Boolean) {
                if (fromUser) b.playerCur.text = Ui.time(progress.toLong())
            }
            override fun onStartTrackingTouch(seekBar: android.widget.SeekBar?) { seeking = true }
            override fun onStopTrackingTouch(seekBar: android.widget.SeekBar?) {
                seeking = false
                seekBar?.let { PlaybackManager.seekTo(it.progress.toLong()) }
            }
        })
        b.playerLyrics.layoutManager = LinearLayoutManager(this)
        b.playerLyrics.adapter = lyricAdapter
        PlaybackManager.addListener(listener)
    }

    override fun onDestroy() {
        PlaybackManager.removeListener(listener)
        super.onDestroy()
    }

    private fun render(s: PlaybackSnapshot) {
        b.playerTitle.text = s.title.ifBlank { "未选择曲目" }
        val kind = when (s.source) {
            com.gusi.music.local.model.Track.SOURCE_ONLINE -> "在线"
            com.gusi.music.local.model.Track.SOURCE_WEBDAV -> "WebDAV"
            else -> ""
        }
        val rateTag = if (s.rate in 0.1f..3f && s.rate != 1f) " · ${s.rate}x" else ""
        b.playerSub.text = listOf(s.artist, s.album, kind.ifBlank { null }, rateTag.ifBlank { null })
            .filter { !it.isNullOrBlank() }.joinToString(" · ")
        b.playerPlay.setImageResource(if (s.playing) R.drawable.ic_notif_pause else R.drawable.ic_notif_play)
        b.playerFav.setImageResource(
            if (s.hasTrack && App.db.isFavorite(s.trackId)) android.R.drawable.btn_star_big_on else android.R.drawable.btn_star_big_off
        )
        b.playerMode.setImageResource(
            when (s.mode) {
                PlayMode.LOOP_ONE -> android.R.drawable.ic_menu_rotate
                PlayMode.SHUFFLE -> R.drawable.ic_nav_fm
                PlayMode.SEQUENTIAL -> R.drawable.ic_nav_playlists
            }
        )
        b.playerCur.text = Ui.time(s.positionMs)
        b.playerDur.text = Ui.time(s.durationMs)
        if (!seeking) b.playerSeek.max = s.durationMs.toInt().coerceAtLeast(1)
        if (!seeking) b.playerSeek.progress = s.positionMs.toInt().coerceIn(0, b.playerSeek.max)
        if (s.hasTrack) {
            App.db.getTrack(s.trackId)?.let { b.playerDisc.setImageBitmap(CoverLoader.load(this, it, 400)) }
        }
        if (s.trackId != currentTrackId) {
            currentTrackId = s.trackId
            loadLyrics(s)
        }
        val idx = LyricParser.indexAt(lyrics, s.positionMs)
        if (idx != lyricIndex) {
            lyricIndex = idx
            lyricAdapter.notifyDataSetChanged()
            if (idx >= 0) {
                val offset = resources.getDimensionPixelSize(R.dimen.player_padding) * 2
                (b.playerLyrics.layoutManager as LinearLayoutManager).scrollToPositionWithOffset(idx, offset)
            }
        }
    }

    private fun loadLyrics(s: PlaybackSnapshot) {
        var text = s.lyricText
        val path = s.lyricsPath ?: if (s.uri.startsWith("file://")) {
            val f = File(s.uri.removePrefix("file://"))
            File(f.parentFile ?: return, f.nameWithoutExtension + ".lrc").absolutePath
        } else null
        if (text.isBlank() && path != null) {
            runCatching {
                val uri = Uri.parse(path)
                text = when (uri.scheme) {
                    "content" -> contentResolver.openInputStream(uri)?.use { it.reader(Charsets.UTF_8).readText() }.orEmpty()
                    "http", "https" -> {
                        val headers = HashMap<String, String>()
                        App.db.getTrack(s.trackId)?.headers?.let { raw ->
                            val arr = org.json.JSONArray(raw)
                            for (i in 0 until arr.length()) {
                                val pair = arr.optJSONArray(i) ?: continue
                                if (pair.length() >= 2) headers[pair.optString(0)] = pair.optString(1)
                            }
                        }
                        com.gusi.music.local.online.Http.get(path, headers, timeoutMs = 8000).body
                    }
                    else -> File(path).readText(Charsets.UTF_8)
                }
            }
        }
        lyrics = LyricParser.parse(text)
        lyricIndex = -1
        b.playerLyrics.visibility = if (lyrics.isEmpty()) View.GONE else View.VISIBLE
        b.playerLyricsEmpty.visibility = if (lyrics.isEmpty()) View.VISIBLE else View.GONE
        lyricAdapter.notifyDataSetChanged()
    }

    private fun showQueue() {
        val items = PlaybackManager.queueTracks()
        if (items.isEmpty()) {
            Ui.toast(this, "播放队列为空")
            return
        }
        val s = PlaybackManager.snapshot()
        val labels = items.mapIndexed { i, t ->
            val mark = if (t.id == s.trackId) "▶ " else "${i + 1}. "
            "$mark${t.displayTitle} — ${t.displayArtist}"
        }.toTypedArray()
        AlertDialog.Builder(this)
            .setTitle("播放队列（${items.size} 首）")
            .setItems(labels) { _, which ->
                PlaybackManager.playTrack(items[which].id)
            }
            .setNegativeButton("关闭", null)
            .show()
    }
}
