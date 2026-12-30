package com.gusi.music.local.ui

import android.content.Intent
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.fragment.app.Fragment
import androidx.recyclerview.widget.LinearLayoutManager
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.databinding.FragmentHomeBinding
import com.gusi.music.local.online.OnlineCollection
import com.gusi.music.local.online.OnlineRepository
import com.gusi.music.local.playback.PlaybackManager
import com.gusi.music.local.playback.RecommendationEngine
import kotlin.concurrent.thread

/** 首页：顶部 4 个纯图标快捷入口 + 最近播放 / 为你推荐 / 在线精选歌单（全圆形封面）。 */
class HomeFragment : Fragment(), Refreshable {

    private var _b: FragmentHomeBinding? = null
    private val b get() = _b!!
    private var onlineLoaded = false
    private var onlinePreview = emptyList<OnlineCollection>()

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        _b = FragmentHomeBinding.inflate(inflater, container, false)
        b.homeSearch.setOnClickListener { startActivity(Intent(requireContext(), SearchActivity::class.java)) }
        b.homeSettings.setOnClickListener { (activity as? MainActivity)?.showTab("settings") }
        b.homeEntryFavorite.setOnClickListener {
            (activity as? MainActivity)?.openLibrary(PlaylistsFragment.SECTION_FAV_SONGS)
        }
        b.homeEntryPlaylists.setOnClickListener {
            (activity as? MainActivity)?.openLibrary(PlaylistsFragment.SECTION_CREATED)
        }
        b.homeEntryRecent.setOnClickListener {
            startActivity(Intent(requireContext(), DetailActivity::class.java).putExtra("type", "recent"))
        }
        b.homeEntrySongs.setOnClickListener { (activity as? MainActivity)?.showTab("songs") }
        b.homeRecentMore.setOnClickListener {
            startActivity(Intent(requireContext(), DetailActivity::class.java).putExtra("type", "recent"))
        }
        b.homeRandomShuffle.setOnClickListener { refresh() }
        b.homeOnlineMore.setOnClickListener { (activity as? MainActivity)?.showTab("online") }
        b.homeOnline.layoutManager = LinearLayoutManager(requireContext(), LinearLayoutManager.HORIZONTAL, false)
        return b.root
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    override fun refresh() {
        if (_b == null) return
        val tracks = App.db.allTracks()
        val recent = App.db.recentTracks(8)
        b.homeEmpty.visibility = if (tracks.isEmpty()) View.VISIBLE else View.GONE
        b.homeRecentTitle.visibility = if (recent.isEmpty()) View.GONE else View.VISIBLE
        b.homeRandomTitle.visibility = if (tracks.isEmpty()) View.GONE else View.VISIBLE

        b.homeRecentTitle.text = if (recent.isEmpty()) "最近播放" else "最近播放（${recent.size}）"
        b.homeRecent.adapter = TrackAdapter(recent, { i -> recent[i].let { PlaybackManager.playTrack(it.id, recent.map { x -> x.id }) } },
            { i -> Ui.trackMenu(requireContext(), recent[i], b.homeRecent.anchorAt(i)) { refresh() } })
        b.homeRecent.setResponsiveColumns(requireContext(), 2)

        val engine = RecommendationEngine.fromDatabase(App.db, trackIds = tracks.map { it.id })
        val recommendedIds = engine.weightedSample(tracks.map { it.id }, minOf(8, tracks.size))
        val byId = tracks.associateBy { it.id }
        val random = recommendedIds.mapNotNull { byId[it] }
        b.homeRandomTitle.text = if (tracks.isEmpty()) "为你推荐" else "为你推荐（${random.size}）"
        b.homeRandom.adapter = TrackAdapter(random, { i -> random[i].let { PlaybackManager.playTrack(it.id, random.map { x -> x.id }) } },
            { i -> Ui.trackMenu(requireContext(), random[i], b.homeRandom.anchorAt(i)) { refresh() } })
        b.homeRandom.setResponsiveColumns(requireContext(), 2)

        if (!onlineLoaded) loadOnlinePreview()
        else renderOnlinePreview()
    }

    private fun loadOnlinePreview() {
        onlineLoaded = true
        thread {
            val groups = runCatching { OnlineRepository.recPlaylistsBySource(App.db, 4) }.getOrDefault(emptyList())
            onlinePreview = groups.flatMap { (def, list) ->
                list.take(3).map { c -> c.copy(desc = c.desc.ifBlank { def.name }) }
            }.take(12)
            activity?.runOnUiThread { if (_b != null) renderOnlinePreview() }
        }
    }

    private fun renderOnlinePreview() {
        if (_b == null) return
        val cards = onlinePreview.map { c ->
            CollectionCardAdapter.CollectionItem(c.name, "${c.songCount} 首 · ${c.desc}", coverUrl = c.pic)
        }
        b.homeOnline.adapter = CollectionCardAdapter(cards, { (activity as? MainActivity)?.showTab("online") })
    }

    override fun onDestroyView() {
        _b = null
        super.onDestroyView()
    }
}
