package com.gusi.music.local.ui

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.fragment.app.Fragment
import androidx.recyclerview.widget.LinearLayoutManager
import com.gusi.music.local.App
import com.gusi.music.local.databinding.FragmentHomeBinding
import com.gusi.music.local.playback.PlaybackManager
import kotlin.random.Random

class HomeFragment : Fragment(), Refreshable {

    private var _b: FragmentHomeBinding? = null
    private val b get() = _b!!

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        _b = FragmentHomeBinding.inflate(inflater, container, false)
        b.homeImport.setOnClickListener { (activity as? MainActivity)?.openImport() }
        b.homeScan.setOnClickListener { (activity as? MainActivity)?.rescan() }
        return b.root
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    override fun refresh() {
        if (_b == null) return
        val stats = App.db.stats()
        val tracks = App.db.allTracks()
        b.homeStatTracks.text = stats.trackCount.toString()
        b.homeStatPlaylists.text = stats.playlistCount.toString()
        b.homeStatSize.text = Ui.size(stats.totalBytes)

        val recent = App.db.recentTracks(8)
        b.homeRecentTitle.text = if (recent.isEmpty()) "最近播放" else "最近播放（${recent.size}）"
        b.homeRecent.adapter = TrackAdapter(recent, { i -> recent[i].let { PlaybackManager.playTrack(it.id, recent.map { x -> x.id }) } },
            { i -> Ui.trackMenu(requireContext(), recent[i], b.homeRecent.anchorAt(i)) { refresh() } })
        b.homeRecent.setResponsiveColumns(requireContext(), 2)

        val random = if (tracks.size <= 10) tracks else tracks.shuffled(Random(System.currentTimeMillis())).take(10)
        b.homeRandomTitle.text = if (tracks.isEmpty()) "随机推荐" else "随机推荐（${random.size}）"
        b.homeRandom.adapter = TrackAdapter(random, { i -> random[i].let { PlaybackManager.playTrack(it.id, random.map { x -> x.id }) } },
            { i -> Ui.trackMenu(requireContext(), random[i], b.homeRandom.anchorAt(i)) { refresh() } })
        b.homeRandom.setResponsiveColumns(requireContext(), 2)
    }

    override fun onDestroyView() {
        _b = null
        super.onDestroyView()
    }
}
