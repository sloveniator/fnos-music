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
import com.gusi.music.local.model.Track
import com.gusi.music.local.online.FmEngine
import com.gusi.music.local.playback.PlaybackManager
import com.gusi.music.local.playback.PlaybackService
import com.gusi.music.local.playback.PlaybackSnapshot
import com.gusi.music.local.playback.RecommendationEngine
import com.gusi.music.local.util.CoverLoader
import kotlin.concurrent.thread

/** FM：三大核心模式置顶 + 在线场景电台（45 频道）+ 可选择的本地离线电台。 */
class FmFragment : Fragment(), Refreshable {

    private var _b: FragmentFmBinding? = null
    private val b get() = _b!!
    private var channel = ""
    private var onlineChannels = FmEngine.FALLBACK_CHANNELS
    private var groupKind = "artist"
    private var localGroups = emptyList<Pair<String, List<Track>>>()

    private val stateListener: (PlaybackSnapshot) -> Unit = { s ->
        if (_b != null) {
            b.fmStatus.text = if (s.hasTrack) "$channel · 正在播放：${s.title} — ${s.artist}" else "$channel · 尚未开始 FM"
        }
    }

    private fun chip(text: String, selected: Boolean, onClick: () -> Unit): TextView =
        TextView(requireContext()).apply {
            this.text = text
            textSize = resources.getDimension(R.dimen.text_caption) / resources.displayMetrics.scaledDensity
            val padH = resources.getDimensionPixelSize(R.dimen.chip_padding_h)
            val padV = resources.getDimensionPixelSize(R.dimen.chip_padding_v)
            setTextColor(Skin.resolve(requireContext(), if (selected) R.color.accent else R.color.muted))
            background = resources.getDrawable(if (selected) R.drawable.bg_chip_selected else R.drawable.bg_chip, null)
            setPadding(padH, padV, padH, padV)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { marginEnd = 8 }
            setOnClickListener { onClick() }
        }

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        _b = FragmentFmBinding.inflate(inflater, container, false)
        Collapsible.attach(b.fmSourceHeader, b.fmSourcePanel, b.fmSourceArrow)
        b.fmOnlineList.setResponsiveColumns(requireContext(), 2)
        b.fmGroupList.layoutManager = LinearLayoutManager(requireContext())

        b.fmModeFamiliar.setOnClickListener { startOnline(FmEngine.FM_TABS[0]) }
        b.fmModeFresh.setOnClickListener { startOnline(FmEngine.FM_TABS[1]) }
        b.fmModeFm.setOnClickListener { startOnline(FmEngine.FM_TABS[2]) }
        FmEngine.sourcePreference = App.db.getSetting("fm_source_pref", "auto")
        paintSourceTabs()
        refreshSourceStatus()

        b.fmAll.setOnClickListener { startChannel("全库漫游", App.db.allTracks().map { it.id }, PlayMode.SHUFFLE) }
        b.fmFavorite.setOnClickListener { startChannel("我喜欢频道", App.db.tracksOfPlaylist(1).map { it.id }, PlayMode.SHUFFLE) }
        paintGroupTabs()

        thread {
            val list = FmEngine.channels()
            activity?.runOnUiThread {
                if (_b == null) return@runOnUiThread
                onlineChannels = list
                b.fmOnlineList.adapter = OnlineChannelAdapter(list.drop(FmEngine.FM_TABS.size)) { ch -> startOnline(ch) }
            }
        }
        return b.root
    }

    private fun paintSourceTabs() {
        b.fmSourceTabs.removeAllViews()
        listOf("auto" to "自动（汽水优先）", "soda" to "汽水音乐", "kw" to "酷我音乐").forEach { (id, name) ->
            b.fmSourceTabs.addView(chip(name, id == FmEngine.sourcePreference) {
                FmEngine.sourcePreference = id
                App.db.setSetting("fm_source_pref", id)
                paintSourceTabs()
                refreshSourceStatus()
            })
        }
    }

    private fun refreshSourceStatus() {
        b.fmSourceStatus.text = "正在检测音源…"
        b.fmSourceHint.text = "音源设置"
        thread {
            val label = FmEngine.sourceLabel()
            activity?.runOnUiThread {
                if (_b == null) return@runOnUiThread
                b.fmSourceStatus.text = "当前曲池：$label"
                val pref = FmEngine.sourcePreference
                b.fmSourceHint.text = if (pref == "auto") "音源设置" else "音源·$label"
                b.fmSourceHint.setTextColor(Skin.resolve(requireContext(),
                    if (pref == "auto") R.color.muted else R.color.accent))
            }
        }
    }

    private fun paintGroupTabs() {
        b.fmGroupTabs.removeAllViews()
        listOf("artist" to "按歌手", "album" to "按专辑").forEach { (kind, label) ->
            b.fmGroupTabs.addView(chip(label, kind == groupKind) {
                groupKind = kind
                paintGroupTabs()
                paintGroups()
            })
        }
    }

    private fun paintGroups() {
        if (_b == null) return
        val all = App.db.allTracks()
        b.fmAllCount.text = if (all.isEmpty()) "曲库为空，先导入本地音乐" else "随机播放 ${all.size} 首本地曲目"
        val fav = App.db.tracksOfPlaylist(1)
        b.fmFavoriteCount.text = if (fav.isEmpty()) "还没有收藏歌曲" else "只播收藏的 ${fav.size} 首"
        localGroups = when (groupKind) {
            "album" -> all.groupBy { it.displayAlbum }.toList().sortedByDescending { it.second.size }
            else -> all.groupBy { it.displayArtist }.toList().sortedByDescending { it.second.size }
        }
        if (localGroups.isEmpty()) {
            b.fmGroupHint.text = "本地曲库暂无歌手/专辑，可在首页导入音频或扫描曲库"
            b.fmGroupList.adapter = null
            return
        }
        b.fmGroupHint.text = "选择${if (groupKind == "artist") "歌手" else "专辑"}，连续收听其作品（共 ${localGroups.size} 组）"
        val cards = localGroups.take(60).map { (name, ts) ->
            CardAdapter.CardItem(name, "${ts.size} 首", CoverLoader.load(requireContext(), ts.first()))
        }
        b.fmGroupList.adapter = CardAdapter(cards, onClick = { i ->
            val (name, ts) = localGroups[i]
            startChannel("${if (groupKind == "artist") "歌手电台" else "专辑电台"} · $name", ts.map { it.id }, PlayMode.SEQUENTIAL)
        })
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
        paintGroups()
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
            // 先入库 pending:// 队列立即开台，由播放服务惰性解析并预热后续 2 首
            val tracks = songs.mapNotNull { s ->
                val t = s.toTrack(PlaybackService.PENDING_SCHEME + s.key)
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
        val shuffled = if (mode == PlayMode.SHUFFLE) {
            RecommendationEngine.fromDatabase(App.db, trackIds = ids).weightedShuffle(ids)
        } else ids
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
                val padH = (28 * parent.resources.displayMetrics.density + 0.5f).toInt()
                val padV = (22 * parent.resources.displayMetrics.density + 0.5f).toInt()
                setPadding(padH, padV, padH, padV)
                layoutParams = RecyclerView.LayoutParams(RecyclerView.LayoutParams.MATCH_PARENT, RecyclerView.LayoutParams.WRAP_CONTENT).apply {
                    bottomMargin = (10 * parent.resources.displayMetrics.density + 0.5f).toInt()
                }
                background = parent.context.getDrawable(R.drawable.bg_card)
            }
            val title = TextView(parent.context).apply {
                textSize = resources.getDimension(R.dimen.text_section) / resources.displayMetrics.scaledDensity; setTextColor(parent.context.getColor(R.color.text_main)); setTypeface(null, android.graphics.Typeface.BOLD)
            }
            val desc = TextView(parent.context).apply {
                textSize = resources.getDimension(R.dimen.text_sub) / resources.displayMetrics.scaledDensity; setTextColor(parent.context.getColor(R.color.muted)); setPadding(0, (4 * resources.displayMetrics.density + 0.5f).toInt(), 0, 0); maxLines = 2
            }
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
