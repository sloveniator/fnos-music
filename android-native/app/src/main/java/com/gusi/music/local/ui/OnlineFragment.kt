package com.gusi.music.local.ui

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.fragment.app.Fragment
import androidx.recyclerview.widget.LinearLayoutManager
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.databinding.FragmentOnlineBinding
import com.gusi.music.local.model.Track
import com.gusi.music.local.online.BuiltinSources
import com.gusi.music.local.online.OnlineCollection
import com.gusi.music.local.online.OnlineLyric
import com.gusi.music.local.online.OnlineRepository
import com.gusi.music.local.online.OnlineSong
import com.gusi.music.local.playback.PlaybackManager
import com.gusi.music.local.playback.PlaybackService
import kotlin.concurrent.thread

/** 在线音乐页：手机端内置数据源 + 第三方 JS 源，能力对齐网页端 #/online。 */
class OnlineFragment : Fragment(), Refreshable {

    private var _b: FragmentOnlineBinding? = null
    private val b get() = _b!!
    private var source = "all"
    private var type = "song"
    private var currentSongs = emptyList<OnlineSong>()
    private var currentCollections = emptyList<OnlineCollection>()

    private fun chip(text: String, selected: Boolean, onClick: () -> Unit): TextView =
        TextView(requireContext()).apply {
            this.text = text
            textSize = 12f
            setTextColor(resources.getColor(if (selected) R.color.bg else R.color.text_main, requireContext().theme))
            background = resources.getDrawable(if (selected) R.drawable.bg_card else R.drawable.bg_circle, null)
            setPadding(28, 16, 28, 16)
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { marginEnd = 12 }
            setOnClickListener { onClick() }
        }

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        _b = FragmentOnlineBinding.inflate(inflater, container, false)
        b.onlineList.setResponsiveColumns(requireContext(), 2)
        paintChips()
        b.onlineSearch.setOnClickListener { doSearch() }
        b.onlineQuery.setOnEditorActionListener { _, _, _ -> doSearch(); true }
        thread { SourceStatus.refresh(App.db) }
        return b.root
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    private fun paintChips() {
        b.onlineSources.removeAllViews()
        val enabled = OnlineRepository.enabledBuiltins(App.db)
        val srcs = listOf("all" to "全部") + BuiltinSources.SOURCES.filter { it.id in enabled }.map { it.id to it.name }
        srcs.forEach { (id, name) ->
            b.onlineSources.addView(chip(name, id == source) { source = id; paintChips(); showDefault() })
        }
        b.onlineTypes.removeAllViews()
        listOf("song" to "单曲", "album" to "专辑", "playlist" to "歌单", "artist" to "歌手").forEach { (id, name) ->
            b.onlineTypes.addView(chip(name, id == type) { type = id; paintChips() })
        }
        b.onlineBoards.removeAllViews()
        b.onlineBoards.addView(chip("歌单广场", true) { showDefault() })
        b.onlineBoards.addView(chip("导入分享链接", false) { importShareLink() })
        OnlineRepository.boards(App.db).forEach { (bid, name) ->
            b.onlineBoards.addView(chip("榜单·$name", false) { showBoard(bid, name) })
        }
        val jsCount = OnlineRepository.enabledJsSources(App.db).size
        val last = App.db.getSetting("source_last_result", "尚未更新")
        b.onlineSourceStatus.text = "内置 ${enabled.size} 源 · 第三方 $jsCount 源 · $last"
    }

    override fun refresh() {
        if (_b == null) return
        paintChips()
        if (currentSongs.isEmpty() && currentCollections.isEmpty()) showDefault()
    }

    private fun showDefault() {
        b.onlineSection.text = "歌单广场"
        thread {
            val list = OnlineRepository.recPlaylists(App.db, 12)
            activity?.runOnUiThread { showCollections(list) }
        }
    }

    private fun showBoard(bid: String, name: String) {
        b.onlineSection.text = "榜单 · $name"
        thread {
            val page = OnlineRepository.boardList(App.db, bid, 100)
            activity?.runOnUiThread { showSongs(page.songs) }
        }
    }

    private fun doSearch() {
        val q = b.onlineQuery.text.toString().trim()
        if (q.isBlank()) { Ui.toast(requireContext(), "请输入关键词"); return }
        b.onlineSection.text = "搜索「$q」"
        Ui.toast(requireContext(), "正在搜索…")
        thread {
            val page = OnlineRepository.searchOneSource(App.db, source, type, q, 1, 30)
            activity?.runOnUiThread {
                if (type == "song") showSongs(page.songs) else showCollections(page.collections)
            }
        }
    }

    private fun importShareLink() {
        Ui.inputDialog(requireContext(), "导入歌单/专辑链接", "") { raw ->
            thread {
                val r = runCatching { OnlineRepository.importUrl(App.db, raw) }.getOrNull()
                activity?.runOnUiThread {
                    if (r == null) Ui.toast(requireContext(), "链接无法识别或该平台暂不支持导入")
                    else {
                        b.onlineSection.text = r.first.name
                        showSongs(r.second)
                    }
                }
            }
        }
    }

    private fun showCollections(list: List<OnlineCollection>) {
        currentSongs = emptyList()
        currentCollections = list
        if (list.isEmpty()) {
            b.onlineList.adapter = null
            Ui.toast(requireContext(), "暂无内容，可检查网络或数据源设置")
            return
        }
        val cards = list.map { c ->
            CardAdapter.CardItem(c.name, "${c.songCount} 首 · ${c.desc.ifBlank { c.source }}", null)
        }
        b.onlineList.adapter = CardAdapter(cards, onClick = { i ->
            val c = list[i]
            b.onlineSection.text = c.name
            thread {
                val d = runCatching { BuiltinSources.collectionDetail(c.source, c.type, c.id) }.getOrNull()
                activity?.runOnUiThread {
                    if (d == null) Ui.toast(requireContext(), "该源暂不支持展开详情") else showSongs(d.second)
                }
            }
        })
    }

    private fun showSongs(list: List<OnlineSong>) {
        currentCollections = emptyList()
        currentSongs = list
        if (list.isEmpty()) {
            b.onlineList.adapter = null
            Ui.toast(requireContext(), "未找到可播放曲目")
            return
        }
        val tracks = list.map { it.toTrack(PlaybackService.PENDING_SCHEME + it.key) }
        b.onlineList.adapter = TrackAdapter(tracks,
            onItemClick = { i -> playOnline(i, appendNext = false) },
            onMoreClick = { i -> playOnline(i, appendNext = true) },
        )
    }

    /** 整列表入库 pending:// 队列立即播放，播放服务按当前曲惰性解析并预热下一首。 */
    private fun playOnline(index: Int, appendNext: Boolean) {
        val song = currentSongs.getOrNull(index) ?: return
        if (appendNext) Ui.toast(requireContext(), "已加入播放队列：${song.name}")
        thread {
            val ids = currentSongs.mapNotNull { s ->
                val t = s.toTrack(PlaybackService.PENDING_SCHEME + s.key)
                App.db.deleteBySourceKey(s.key)
                App.db.upsertTracks(listOf(t))
                App.db.findBySourceKey(s.key)?.id
            }
            val id = ids.getOrNull(index) ?: return@thread
            activity?.runOnUiThread {
                if (appendNext) PlaybackManager.appendToQueue(id)
                else PlaybackManager.playTrack(id, ids)
            }
        }
    }

    override fun onDestroyView() {
        _b = null
        super.onDestroyView()
    }
}

/** 后台数据源状态刷新（不影响 UI 线程）。 */
object SourceStatus {
    fun refresh(db: com.gusi.music.local.db.Database) {
        com.gusi.music.local.online.SourceUpdater.seedBuiltins(db)
    }
}
