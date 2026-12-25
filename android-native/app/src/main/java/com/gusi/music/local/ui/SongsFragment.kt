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
import com.gusi.music.local.model.Track
import com.gusi.music.local.playback.PlaybackManager
import com.gusi.music.local.util.CoverLoader

class SongsFragment : Fragment(), Refreshable {

    private var _b: FragmentSongsBinding? = null
    private val b get() = _b!!
    private var tab = 0
    private var sort = 0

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
            override fun onTabSelected(t: com.google.android.material.tabs.TabLayout.Tab) { tab = t.position; refresh() }
            override fun onTabUnselected(t: com.google.android.material.tabs.TabLayout.Tab) {}
            override fun onTabReselected(t: com.google.android.material.tabs.TabLayout.Tab) {}
        })
        b.songsSearch.setOnClickListener { startActivity(Intent(requireContext(), SearchActivity::class.java)) }
        b.songsSort.setOnClickListener {
            sort = (sort + 1) % sorts.size
            Ui.toast(requireContext(), sorts[sort].first)
            refresh()
        }
        b.songsList.layoutManager = LinearLayoutManager(requireContext())
        return b.root
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    override fun refresh() {
        if (_b == null) return
        val all = sorts[sort].second(App.db.allTracks())
        if (tab == 0) {
            b.songsList.adapter = TrackAdapter(all, { i ->
                all[i].let { PlaybackManager.playTrack(it.id, all.map { x -> x.id }) }
            }, { i -> Ui.trackMenu(requireContext(), all[i], b.songsList.anchorAt(i)) { refresh() } })
            return
        }
        val groups: List<Pair<String, List<Track>>> = when (tab) {
            1 -> all.groupBy { it.displayAlbum }.toList().sortedBy { it.first.lowercase() }
            2 -> all.groupBy { it.displayArtist }.toList().sortedBy { it.first.lowercase() }
            else -> all.groupBy { it.folder.ifBlank { "未知目录" } }.toList().sortedBy { it.first.lowercase() }
        }
        val type = when (tab) { 1 -> "album"; 2 -> "artist"; else -> "folder" }
        val cards = groups.map { (key, ts) ->
            CardAdapter.CardItem(key, "${ts.size} 首", CoverLoader.load(requireContext(), ts.first()))
        }
        b.songsList.adapter = CardAdapter(cards, onClick = { i ->
            startActivity(
                Intent(requireContext(), DetailActivity::class.java)
                    .putExtra("type", type).putExtra("key", groups[i].first)
            )
        })
    }

    override fun onDestroyView() {
        _b = null
        super.onDestroyView()
    }
}
