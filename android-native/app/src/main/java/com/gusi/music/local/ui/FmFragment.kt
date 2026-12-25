package com.gusi.music.local.ui

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView
import androidx.fragment.app.Fragment
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.databinding.FragmentFmBinding
import com.gusi.music.local.model.PlayMode
import com.gusi.music.local.online.FmEngine
import com.gusi.music.local.playback.PlaybackManager
import com.gusi.music.local.playback.PlaybackService
import com.gusi.music.local.playback.PlaybackSnapshot
import kotlin.concurrent.thread
import kotlin.random.Random

/** FM：在线场景电台（45 频道，对齐网页端）+ 本地离线频道。 */
class FmFragment : Fragment(), Refreshable {

    private var _b: FragmentFmBinding? = null
    private val b get() = _b!!
    private var channel = ""
    private var onlineChannels = FmEngine.FALLBACK_CHANNELS

    private val stateListener: (PlaybackSnapshot) -> Unit = { s ->
        if (_b != null) {
            b.fmStatus.text = if (s.hasTrack) "$channel · 正在播放：${s.title} — ${s.artist}" else "$channel · 尚未开始 FM"
        }
    }

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        _b = FragmentFmBinding.inflate(inflater, container, false)
        b.fmOnlineList.setResponsiveColumns(requireContext(), 3)
        b.fmAll.setOnClickListener { startChannel("全库漫游", App.db.allTracks().map { it.id }, PlayMode.SHUFFLE) }
        b.fmFavorite.setOnClickListener { startChannel("我喜欢频道", App.db.tracksOfPlaylist(1).map { it.id }, PlayMode.SHUFFLE) }
        b.fmArtist.setOnClickListener {
            val groups = App.db.allTracks().groupBy { it.displayArtist }
            val key = groups.keys.toList().randomOrNull() ?: ""
            startChannel("歌手电台 · $key", groups[key].orEmpty().map { it.id }, PlayMode.SEQUENTIAL)
        }
        b.fmAlbum.setOnClickListener {
            val groups = App.db.allTracks().groupBy { it.displayAlbum }
            val key = groups.keys.toList().randomOrNull() ?: ""
            startChannel("专辑电台 · $key", groups[key].orEmpty().map { it.id }, PlayMode.SEQUENTIAL)
        }
        thread {
            val list = FmEngine.channels()
            activity?.runOnUiThread {
                if (_b == null) return@runOnUiThread
                onlineChannels = list
                b.fmOnlineList.adapter = OnlineChannelAdapter(list) { ch -> startOnline(ch) }
            }
        }
        return b.root
    }

    override fun onResume() {
        super.onResume()
        PlaybackManager.addListener(stateListener)
        refresh()
    }

    override fun onPause() {
        PlaybackManager.removeListener(stateListener)
        super.onPause()
    }

    override fun refresh() {
        if (_b == null) return
        channel = App.db.getSetting("fm_channel_name", channel)
        if (channel.isEmpty()) b.fmStatus.text = "尚未开始 FM · 本地曲库共 ${App.db.stats().trackCount} 首"
    }

    /** 打开 APP 自动开台：复用上次频道与播放位置。 */
    fun autoplayLast() {
        if (PlaybackManager.snapshot().playing) return
        val key = App.db.getSetting("fm_channel_key", "")
        if (key.isBlank()) return
        val ch = onlineChannels.firstOrNull { it.key == key }
        if (ch != null) startOnline(ch, silent = true) else thread { startOnlineByKey(key, silent = true) }
    }

    private fun startOnlineByKey(key: String, silent: Boolean) {
        val ch = FmEngine.channels().firstOrNull { it.key == key } ?: return
        activity?.runOnUiThread { startOnline(ch, silent) }
    }

    private fun startOnline(ch: FmEngine.Channel, silent: Boolean = false) {
        channel = ch.name
        App.db.setSetting("fm_channel_key", ch.key)
        App.db.setSetting("fm_channel_name", ch.name)
        Ui.toast(requireContext(), "正在开启「${ch.name}」…")
        thread {
            val songs = FmEngine.pool(ch, 60)
            if (songs.isEmpty()) {
                activity?.runOnUiThread { if (!silent) Ui.toast(requireContext(), "频道暂无可用曲目，请检查网络") }
                return@thread
            }
            // 不再串行预解析 30 首才起播：先入库 pending:// 队列立即开台，
            // 由播放服务在轮到该曲时惰性解析、并在起播后预热后续 2 首。
            val tracks = songs.mapNotNull { s ->
                val t = s.toTrack(PlaybackService.PENDING_SCHEME + s.key)
                App.db.deleteBySourceKey(s.key)
                App.db.upsertTracks(listOf(t))
                App.db.findBySourceKey(s.key)
            }
            activity?.runOnUiThread {
                if (tracks.isEmpty()) {
                    if (!silent) Ui.toast(requireContext(), "频道曲目入库失败，请检查网络或更新数据源")
                    return@runOnUiThread
                }
                PlaybackManager.setQueue(tracks.map { it.id }, 0, PlayMode.SEQUENTIAL)
                if (!silent) Ui.toast(requireContext(), "已开启 ${ch.name}（${tracks.size} 首）")
            }
        }
    }

    private fun startChannel(name: String, ids: List<Long>, mode: PlayMode) {
        if (ids.isEmpty()) {
            Ui.toast(requireContext(), "本地曲库暂无可用于该频道的歌曲")
            return
        }
        channel = name
        App.db.setSetting("fm_channel_key", "local")
        App.db.setSetting("fm_channel_name", name)
        val shuffled = if (mode == PlayMode.SHUFFLE) ids.shuffled(Random(System.currentTimeMillis())) else ids
        PlaybackManager.setQueue(shuffled, 0, mode)
        Ui.toast(requireContext(), "已开启 $name（${shuffled.size} 首）")
    }

    override fun onDestroyView() {
        _b = null
        super.onDestroyView()
    }

    class OnlineChannelAdapter(
        private val items: List<FmEngine.Channel>,
        private val onClick: (FmEngine.Channel) -> Unit,
    ) : RecyclerView.Adapter<OnlineChannelAdapter.VH>() {
        class VH(val view: LinearLayout, val title: TextView, val desc: TextView) : RecyclerView.ViewHolder(view)

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
            val v = LinearLayout(parent.context).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(28, 22, 28, 22)
                layoutParams = RecyclerView.LayoutParams(RecyclerView.LayoutParams.MATCH_PARENT, RecyclerView.LayoutParams.WRAP_CONTENT).apply {
                    bottomMargin = 10
                }
                background = parent.context.getDrawable(R.drawable.bg_card)
            }
            val title = TextView(parent.context).apply { textSize = 16f; setTextColor(parent.context.getColor(R.color.text_main)); setTypeface(null, android.graphics.Typeface.BOLD) }
            val desc = TextView(parent.context).apply { textSize = 12f; setTextColor(parent.context.getColor(R.color.muted)); setPadding(0, 4, 0, 0) }
            v.addView(title); v.addView(desc)
            return VH(v, title, desc)
        }

        override fun onBindViewHolder(holder: VH, position: Int) {
            val c = items[position]
            holder.title.text = if (c.rate != 1f) "${c.name} · ${c.rate}x" else c.name
            holder.desc.text = c.desc
            holder.view.setOnClickListener { onClick(c) }
        }

        override fun getItemCount(): Int = items.size
    }
}
