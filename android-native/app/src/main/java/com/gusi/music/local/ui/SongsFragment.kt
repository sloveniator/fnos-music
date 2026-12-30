package com.gusi.music.local.ui

import android.content.Intent
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.fragment.app.Fragment
import androidx.recyclerview.widget.LinearLayoutManager
import com.gusi.music.local.App
import com.gusi.music.local.databinding.FragmentSongsBinding
import com.gusi.music.local.library.BatchOps
import com.gusi.music.local.model.Track
import com.gusi.music.local.playback.PlaybackManager

class SongsFragment : Fragment(), Refreshable {

    private var _b: FragmentSongsBinding? = null
    private val b get() = _b!!
    private var tab = 0
    private var sort = 0
    private var allTracks = emptyList<Track>()
    private val selection = SelectionManager { enabled, ids -> renderSelection(enabled, ids) }

    private val sorts = arrayOf(
        "按标题" to { l: List<Track> -> l.sortedBy { it.displayTitle.lowercase() } },
        "按歌手" to { l: List<Track> -> l.sortedBy { it.displayArtist.lowercase() } },
        "按时长" to { l: List<Track> -> l.sortedByDescending { it.durationMs } },
        "按添加时间" to { l: List<Track> -> l.sortedByDescending { it.addedAt } },
    )

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        _b = FragmentSongsBinding.inflate(inflater, container, false)
        listOf("歌曲", "专辑", "歌手", "文件夹").forEach { b.songsTabs.addTab(b.songsTabs.newTab().setText(it)) }
        b.songsTabs.addOnTabSelectedListener(object : com.google.android.material.tabs.TabLayout.OnTabSelectedListener {
            override fun onTabSelected(t: com.google.android.material.tabs.TabLayout.Tab) { tab = t.position; selection.exit(); refresh() }
            override fun onTabUnselected(t: com.google.android.material.tabs.TabLayout.Tab) {}
            override fun onTabReselected(t: com.google.android.material.tabs.TabLayout.Tab) {}
        })
        b.songsSearch.setOnClickListener { startActivity(Intent(requireContext(), SearchActivity::class.java)) }
        b.songsSort.setOnClickListener {
            sort = (sort + 1) % sorts.size
            Ui.toast(requireContext(), sorts[sort].first)
            refresh()
        }
        b.songsSelect.setOnClickListener { selection.enter() }
        b.songsSelectCancel.setOnClickListener { selection.exit() }
        b.songsSelectAll.setOnClickListener {
            if (selection.selectedIds.size == allTracks.size && allTracks.isNotEmpty()) selection.clear()
            else selection.selectAll(allTracks.map { it.id })
        }
        b.songsBatchDownload.setOnClickListener {
            val picked = selectedTracks()
            if (picked.isNotEmpty()) showBatchProgressDialog(requireContext(), picked)
        }
        b.songsBatchFavorite.setOnClickListener {
            val picked = selectedTracks()
            val favIds = App.db.favoriteIds()
            val act = if (picked.isNotEmpty() && picked.all { it.id in favIds })
                BatchOps.Action.FAVORITE_REMOVE else BatchOps.Action.FAVORITE_ADD
            val n = BatchOps.apply(App.db, act, picked, favIds)
            Ui.toast(requireContext(), if (act == BatchOps.Action.FAVORITE_ADD) "已加入我喜欢 $n 首" else "已取消喜欢 $n 首")
            selection.exit()
            refresh()
        }
        b.songsBatchPlaylist.setOnClickListener {
            val picked = selectedTracks()
            val playlists = App.db.playlists().filter { !it.builtIn }
            if (playlists.isEmpty()) Ui.toast(requireContext(), "请先在「歌单」页新建一个歌单")
            else Ui.actionSheet(requireContext(), "加入歌单", playlists.map { it.name }) { idx ->
                BatchOps.apply(App.db, BatchOps.Action.ADD_TO_PLAYLIST, picked, App.db.favoriteIds(), playlists[idx].id)
                Ui.toast(requireContext(), "已加入「${playlists[idx].name}」")
                selection.exit()
                refresh()
            }
        }
        b.songsBatchQueue.setOnClickListener {
            val picked = selectedTracks()
            if (picked.isEmpty()) return@setOnClickListener
            PlaybackManager.appendToQueue(picked.map { it.id })
            Ui.toast(requireContext(), "已加入播放队列 ${picked.size} 首")
            selection.exit()
        }
        b.songsBatchMore.setOnClickListener {
            val picked = selectedTracks()
            if (picked.isEmpty()) return@setOnClickListener
            Ui.batchActions(requireContext(), picked) { selection.exit(); refresh() }
        }
        b.songsList.layoutManager = LinearLayoutManager(requireContext())
        return b.root
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    private fun selectedTracks(): List<Track> = allTracks.filter { it.id in selection.selectedIds }

    override fun refresh() {
        if (_b == null) return
        allTracks = sorts[sort].second(App.db.allTracks())
        b.songsSelect.visibility = if (tab == 0 && allTracks.isNotEmpty()) View.VISIBLE else View.GONE
        if (tab == 0) {
            b.songsList.adapter = TrackAdapter(allTracks, { i ->
                allTracks[i].let { PlaybackManager.playTrack(it.id, allTracks.map { x -> x.id }) }
            }, { i -> Ui.trackMenu(requireContext(), allTracks[i], b.songsList.anchorAt(i),
                onMultiSelect = { selection.enter(allTracks[i].id) }) { refresh() } }, selection)
            renderSelection(selection.selectionEnabled, selection.selectedIds)
            return
        }
        val groups: List<Pair<String, List<Track>>> = when (tab) {
            1 -> allTracks.groupBy { it.displayAlbum }.toList().sortedBy { it.first.lowercase() }
            2 -> allTracks.groupBy { it.displayArtist }.toList().sortedBy { it.first.lowercase() }
            else -> allTracks.groupBy { it.folder.ifBlank { "未知目录" } }.toList().sortedBy { it.first.lowercase() }
        }
        val type = when (tab) { 1 -> "album"; 2 -> "artist"; else -> "folder" }
        val cards = groups.map { (key, ts) ->
            CardAdapter.CardItem(key, "${ts.size} 首", coverUrl = ts.first().pic)
        }
        b.songsList.adapter = CardAdapter(cards, onClick = { i ->
            startActivity(
                Intent(requireContext(), DetailActivity::class.java)
                    .putExtra("type", type).putExtra("key", groups[i].first)
            )
        })
        renderSelection(selection.selectionEnabled, selection.selectedIds)
    }

    private fun renderSelection(enabled: Boolean, selected: Set<Long>) {
        val active = enabled && tab == 0
        b.songsSelect.visibility = if (tab == 0 && allTracks.isNotEmpty() && !active) View.VISIBLE else View.GONE
        b.songsSelectBar.visibility = if (active) View.VISIBLE else View.GONE
        b.songsBatchBar.visibility = if (active) View.VISIBLE else View.GONE
        b.songsSelectCount.text = "已选 ${selected.size} 首"
        b.songsSelectAll.text = if (allTracks.isNotEmpty() && selected.size == allTracks.size) "取消全选" else "全选"
    }

    override fun onDestroyView() {
        _b = null
        super.onDestroyView()
    }
}
