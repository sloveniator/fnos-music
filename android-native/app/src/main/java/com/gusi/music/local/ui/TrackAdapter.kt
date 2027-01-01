package com.gusi.music.local.ui

import android.graphics.drawable.Drawable
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.recyclerview.widget.RecyclerView
import com.gusi.music.local.R
import com.gusi.music.local.databinding.ItemSongBinding
import com.gusi.music.local.model.Track
import com.gusi.music.local.playback.PlaybackSnapshot
import com.gusi.music.local.playback.PlaybackManager
import com.gusi.music.local.util.CoverLoader

/** 多选宿主：传入后行项目支持长按进入选择态、点击切换勾选。 */
interface SelectionHost {
    val selectionEnabled: Boolean
    val selectedIds: Set<Long>
    fun onToggleSelect(id: Long)
    fun onEnterSelect(id: Long)
}

class TrackAdapter(
    private val items: List<Track>,
    private val onItemClick: (Int) -> Unit,
    private val onMoreClick: (Int) -> Unit,
    private val selectionHost: SelectionHost? = null,
) : RecyclerView.Adapter<TrackAdapter.VH>() {

    private var currentId: Long = -1
    private val enteredPositions = mutableSetOf<Int>()

    inner class VH(val binding: ItemSongBinding) : RecyclerView.ViewHolder(binding.root) {
        val defaultBg: Drawable? = binding.root.context
            .obtainStyledAttributes(intArrayOf(android.R.attr.selectableItemBackground))
            .let { ta -> try { ta.getDrawable(0) } finally { ta.recycle() } }
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH =
        VH(ItemSongBinding.inflate(LayoutInflater.from(parent.context), parent, false))

    override fun onBindViewHolder(holder: VH, position: Int) {
        val t = items[position]
        val b = holder.binding
        val selectMode = selectionHost?.selectionEnabled == true
        val selected = selectMode && selectionHost?.selectedIds?.contains(t.id) == true
        val playing = t.id == currentId
        // 第七轮唱片内页曲目表：等宽序号（01 起），正在播放时序号随标题走强调色
        b.songIndex.text = "%02d".format(position + 1)
        b.songIndex.setTextColor(
            Skin.resolve(b.root.context, if (playing) R.color.accent else R.color.muted)
        )
        b.songTitle.text = t.displayTitle
        b.songTitle.setTextColor(
            Skin.resolve(b.root.context, if (playing) R.color.accent else R.color.text_main)
        )
        b.songSub.text = if (playing) "正在播放 · ${t.displayArtist}" else "${t.displayArtist} · ${t.displayAlbum}"
        b.songSub.setTextColor(
            Skin.resolve(b.root.context, if (playing) R.color.accent2 else R.color.muted)
        )
        b.songDur.text = Ui.time(t.durationMs)
        b.songCover.visibility = if (selectMode) View.GONE else View.VISIBLE
        b.songCheck.visibility = if (selectMode) View.VISIBLE else View.GONE
        b.songCheck.isChecked = selected
        b.songMore.visibility = if (selectMode) View.GONE else View.VISIBLE
        b.root.background = if (selected) b.root.context.getDrawable(R.drawable.bg_row_selected) else holder.defaultBg
        if (!selectMode) CoverLoader.bind(b.songCover, t)
        if (enteredPositions.add(position)) Motion.itemEnter(b.root, position)
        Motion.pressable(b.root)
        b.root.setOnClickListener {
            if (selectMode) selectionHost?.onToggleSelect(t.id) else onItemClick(position)
        }
        // 长按歌曲栏、封面或歌名/副标题均弹出单曲操作菜单；批量多选入口由菜单「多选」提供。
        // Android 的 setOnLongClickListener 会自动把子 View 置为 clickable=true 并吞掉轻触事件，
        // 因此必须把子 View 的轻触显式转发给整行，确保轻触封面/歌名/副标题/时长即可直接播放。
        val showMenu = { onMoreClick(position); true }
        b.root.setOnLongClickListener { showMenu() }
        b.songCover.setOnLongClickListener { showMenu() }
        b.songTitle.setOnLongClickListener { showMenu() }
        b.songSub.setOnLongClickListener { showMenu() }
        b.songDur.setOnLongClickListener { showMenu() }
        b.songCover.setOnClickListener { b.root.performClick() }
        b.songTitle.setOnClickListener { b.root.performClick() }
        b.songSub.setOnClickListener { b.root.performClick() }
        b.songDur.setOnClickListener { b.root.performClick() }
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

    fun notifySelectionChanged() = notifyDataSetChanged()
}

/** 专辑 / 歌手 / 文件夹 / 歌单的卡片列表。 */
class CardAdapter(
    private val items: List<CardItem>,
    private val onClick: (Int) -> Unit,
    private val onLongClick: ((Int) -> Unit)? = null,
) : RecyclerView.Adapter<CardAdapter.VH>() {

    data class CardItem(val title: String, val sub: String, val cover: android.graphics.Bitmap? = null, val coverUrl: String = "")

    inner class VH(val binding: com.gusi.music.local.databinding.ItemCardBinding) : RecyclerView.ViewHolder(binding.root)

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH =
        VH(com.gusi.music.local.databinding.ItemCardBinding.inflate(LayoutInflater.from(parent.context), parent, false))

    override fun onBindViewHolder(holder: VH, position: Int) {
        val c = items[position]
        holder.binding.cardTitle.text = c.title
        holder.binding.cardSub.text = c.sub
        if (c.coverUrl.isNotBlank()) CoverLoader.bindUrl(holder.binding.cardCover, c.coverUrl, c.title)
        else if (c.cover != null) holder.binding.cardCover.setImageBitmap(c.cover)
        else CoverLoader.bindUrl(holder.binding.cardCover, "", c.title)
        holder.binding.root.setOnClickListener { onClick(position) }
        onLongClick?.let { cb -> holder.binding.root.setOnLongClickListener { cb(position); true } }
    }

    override fun getItemCount(): Int = items.size
}
