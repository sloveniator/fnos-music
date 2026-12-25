package com.gusi.music.local.ui

import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.recyclerview.widget.RecyclerView
import com.gusi.music.local.App
import com.gusi.music.local.databinding.ItemSongBinding
import com.gusi.music.local.model.Track
import com.gusi.music.local.playback.PlaybackSnapshot
import com.gusi.music.local.playback.PlaybackManager
import com.gusi.music.local.util.CoverLoader

class TrackAdapter(
    private val items: List<Track>,
    private val onItemClick: (Int) -> Unit,
    private val onMoreClick: (Int) -> Unit,
) : RecyclerView.Adapter<TrackAdapter.VH>() {

    private var currentId: Long = -1

    inner class VH(val binding: ItemSongBinding) : RecyclerView.ViewHolder(binding.root)

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH =
        VH(ItemSongBinding.inflate(LayoutInflater.from(parent.context), parent, false))

    override fun onBindViewHolder(holder: VH, position: Int) {
        val t = items[position]
        val b = holder.binding
        b.songTitle.text = t.displayTitle
        b.songTitle.setTextColor(
            b.root.context.getColor(if (t.id == currentId) com.gusi.music.local.R.color.accent else com.gusi.music.local.R.color.text_main)
        )
        b.songSub.text = "${t.displayArtist} · ${t.displayAlbum}"
        b.songDur.text = Ui.time(t.durationMs)
        b.songCover.setImageBitmap(CoverLoader.load(b.root.context, t))
        b.root.setOnClickListener { onItemClick(position) }
        b.songMore.setOnClickListener { onMoreClick(position) }
    }

    override fun getItemCount(): Int = items.size

    fun setPlaying(s: PlaybackSnapshot) {
        val old = currentId
        currentId = s.trackId
        if (old != currentId) notifyDataSetChanged()
    }

    fun playAllFrom(position: Int) {
        val ids = items.filter { !it.deleted }.map { it.id }
        if (ids.isEmpty()) return
        val start = ids.indexOf(items[position].id).coerceAtLeast(0)
        PlaybackManager.setQueue(ids, start)
    }
}

/** 专辑 / 歌手 / 文件夹 / 歌单的卡片列表。 */
class CardAdapter(
    private val items: List<CardItem>,
    private val onClick: (Int) -> Unit,
    private val onLongClick: ((Int) -> Unit)? = null,
) : RecyclerView.Adapter<CardAdapter.VH>() {

    data class CardItem(val title: String, val sub: String, val cover: android.graphics.Bitmap? = null)

    inner class VH(val binding: com.gusi.music.local.databinding.ItemCardBinding) : RecyclerView.ViewHolder(binding.root)

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH =
        VH(com.gusi.music.local.databinding.ItemCardBinding.inflate(LayoutInflater.from(parent.context), parent, false))

    override fun onBindViewHolder(holder: VH, position: Int) {
        val c = items[position]
        holder.binding.cardTitle.text = c.title
        holder.binding.cardSub.text = c.sub
        if (c.cover != null) holder.binding.cardCover.setImageBitmap(c.cover)
        holder.binding.root.setOnClickListener { onClick(position) }
        onLongClick?.let { cb -> holder.binding.root.setOnLongClickListener { cb(position); true } }
    }

    override fun getItemCount(): Int = items.size
}
