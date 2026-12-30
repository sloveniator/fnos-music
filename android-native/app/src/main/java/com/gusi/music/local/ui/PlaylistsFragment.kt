package com.gusi.music.local.ui

import android.content.Intent
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.appcompat.app.AlertDialog
import androidx.fragment.app.Fragment
import com.gusi.music.local.App
import com.gusi.music.local.databinding.FragmentPlaylistsBinding
import com.gusi.music.local.model.Playlist
import com.gusi.music.local.online.BuiltinSources
import com.gusi.music.local.online.OnlineCollection
import com.gusi.music.local.playback.PlaybackManager
import com.gusi.music.local.util.CoverLoader

/** 音乐库：我喜欢的歌曲 / 我喜欢的歌单 / 我创建的歌单 三分区，共享同一数据库事实源。 */
class PlaylistsFragment : Fragment(), Refreshable {

    companion object {
        const val SECTION_FAV_SONGS = "fav_songs"
        const val SECTION_FAV_PLAYLISTS = "fav_playlists"
        const val SECTION_CREATED = "created"
    }

    private var _b: FragmentPlaylistsBinding? = null
    private val b get() = _b!!
    private var section = SECTION_FAV_SONGS

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        _b = FragmentPlaylistsBinding.inflate(inflater, container, false)
        b.libTabFavSongs.setOnClickListener { Motion.springTap(b.libTabFavSongs); selectSection(SECTION_FAV_SONGS) }
        b.libTabFavPlaylists.setOnClickListener { Motion.springTap(b.libTabFavPlaylists); selectSection(SECTION_FAV_PLAYLISTS) }
        b.libTabCreated.setOnClickListener { Motion.springTap(b.libTabCreated); selectSection(SECTION_CREATED) }
        b.plFavorite.setOnClickListener { openDetail("favorite", "", -1) }
        b.libFavSongsMore.setOnClickListener { openDetail("favorite", "", -1) }
        b.plRecent.setOnClickListener { openDetail("recent", "", -1) }
        b.plTrash.setOnClickListener { openDetail("trash", "", -1) }
        b.plCreate.setOnClickListener {
            Ui.inputDialog(requireContext(), "新建歌单", "歌单名称") { name ->
                val id = App.db.createPlaylist(name)
                if (id > 0) {
                    Ui.toast(requireContext(), "已创建歌单「$name」")
                    selectSection(SECTION_CREATED)
                } else Ui.toast(requireContext(), "同名歌单已存在")
            }
        }
        b.libFavPlaylistsEmpty.setOnClickListener { (activity as? MainActivity)?.showTab("online") }
        b.plList.setResponsiveColumns(requireContext(), 2)
        b.plOnlineList.setResponsiveColumns(requireContext(), 2)
        b.libFavSongsList.setResponsiveColumns(requireContext(), 2)
        return b.root
    }

    /** 供首页快捷入口与音乐库内部切换到指定分区。 */
    fun selectSection(name: String) {
        section = when (name) {
            SECTION_FAV_PLAYLISTS -> SECTION_FAV_PLAYLISTS
            SECTION_CREATED -> SECTION_CREATED
            else -> SECTION_FAV_SONGS
        }
        if (_b != null) {
            // 分区切换同时从数据库重读三类内容，避免新建歌单/收藏后列表与空态滞后。
            refresh()
            b.libScroll.scrollTo(0, 0)
        }
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    override fun refresh() {
        if (_b == null) return
        val stats = App.db.stats()
        val favTracks = App.db.tracksOfPlaylist(Playlist.FAVORITE_ID)
        val recentTracks = App.db.recentTracks(100)
        b.plFavoriteCount.text = "${favTracks.size} 首"
        b.plRecentCount.text = "${recentTracks.size} 首"
        b.plTrashCount.text = "${stats.trashCount} 首"
        CoverLoader.bindUrl(b.plFavoriteCover, favTracks.firstOrNull()?.pic.orEmpty(), "我喜欢")
        CoverLoader.bindUrl(b.plRecentCover, recentTracks.firstOrNull()?.pic.orEmpty(), "最近播放")

        b.libFavSongsTitle.text = "我喜欢的歌曲（${favTracks.size}）"
        val preview = favTracks.take(8)
        b.libFavSongsEmpty.visibility = if (favTracks.isEmpty()) View.VISIBLE else View.GONE
        b.libFavSongsList.visibility = if (preview.isEmpty()) View.GONE else View.VISIBLE
        b.libFavSongsList.adapter = TrackAdapter(preview, { i ->
            PlaybackManager.playTrack(preview[i].id, favTracks.map { it.id })
        }, { i -> Ui.trackMenu(requireContext(), preview[i], b.libFavSongsList.anchorAt(i),
            sourcePlaylistId = Playlist.FAVORITE_ID) { refresh() } })

        val custom = App.db.playlists().filter { !it.builtIn }
        val cards = custom.map { p ->
            val ts = App.db.tracksOfPlaylist(p.id)
            CardAdapter.CardItem(p.name, "${ts.size} 首", coverUrl = ts.firstOrNull()?.pic.orEmpty())
        }
        b.plList.adapter = CardAdapter(
            cards,
            { i -> openDetail("playlist", custom[i].name, custom[i].id) },
        ) { position ->
            val p = custom[position]
            AlertDialog.Builder(requireContext())
                .setTitle(p.name)
                .setItems(arrayOf("打开歌单", "重命名", "删除歌单")) { _, which ->
                    when (which) {
                        0 -> openDetail("playlist", p.name, p.id)
                        1 -> Ui.inputDialog(requireContext(), "重命名歌单", p.name) { name ->
                            App.db.renamePlaylist(p.id, name); refresh()
                        }
                        2 -> AlertDialog.Builder(requireContext())
                            .setTitle("删除歌单「${p.name}」？")
                            .setMessage("只删除歌单本身，不删除本地音频文件。")
                            .setNegativeButton("取消", null)
                            .setPositiveButton("删除") { _, _ -> App.db.deletePlaylist(p.id); refresh() }
                            .show()
                    }
                }.show()
        }
        b.libCreatedEmpty.visibility = if (custom.isEmpty()) View.VISIBLE else View.GONE
        renderOnlineFavorites()
        renderSections()
    }

    private fun renderSections() {
        val activeTab = when (section) {
            SECTION_FAV_PLAYLISTS -> b.libTabFavPlaylists
            SECTION_CREATED -> b.libTabCreated
            else -> b.libTabFavSongs
        }
        for (tab in listOf(b.libTabFavSongs, b.libTabFavPlaylists, b.libTabCreated)) {
            val on = tab == activeTab
            tab.setBackgroundResource(if (on) com.gusi.music.local.R.drawable.bg_fx_chip_on
            else com.gusi.music.local.R.drawable.bg_fx_chip)
            tab.setTextColor(if (on) Skin.resolve(requireContext(), com.gusi.music.local.R.color.accent)
            else requireContext().getColor(com.gusi.music.local.R.color.text_main))
        }
        b.libSectionFavSongs.visibility = if (section == SECTION_FAV_SONGS) View.VISIBLE else View.GONE
        b.libSectionFavPlaylists.visibility = if (section == SECTION_FAV_PLAYLISTS) View.VISIBLE else View.GONE
        b.libSectionCreated.visibility = if (section == SECTION_CREATED) View.VISIBLE else View.GONE
    }

    /** 在线收藏歌单按 favoriteKey 直接映射自在线收藏表，单一事实源，点击可打开真实在线详情。 */
    private fun renderOnlineFavorites() {
        val favs = App.db.onlineCollectionFavorites()
        b.plOnlineHeader.visibility = if (favs.isEmpty()) View.GONE else View.VISIBLE
        b.plOnlineList.visibility = if (favs.isEmpty()) View.GONE else View.VISIBLE
        b.libFavPlaylistsEmpty.visibility = if (favs.isEmpty()) View.VISIBLE else View.GONE
        if (favs.isEmpty()) {
            b.plOnlineList.adapter = null
            return
        }
        b.plOnlineTitle.text = "我喜欢的歌单（${favs.size}）"
        val cards = favs.map { c ->
            CardAdapter.CardItem(
                c.name,
                "在线 · ${BuiltinSources.sourceName(c.source)} · ${c.songCount} 首",
                coverUrl = c.pic,
            )
        }
        b.plOnlineList.adapter = CardAdapter(
            cards,
            { i -> openOnlineCollection(favs[i]) },
        ) { i ->
            val c = favs[i]
            AlertDialog.Builder(requireContext())
                .setTitle(c.name)
                .setItems(arrayOf("打开歌单", "取消收藏")) { _, which ->
                    when (which) {
                        0 -> openOnlineCollection(c)
                        1 -> {
                            App.db.toggleOnlineCollectionFavorite(c)
                            Ui.toast(requireContext(), "已取消收藏「${c.name}」")
                            (activity as? MainActivity)?.refreshAll()
                            refresh()
                        }
                    }
                }.show()
        }
    }

    private fun openOnlineCollection(c: OnlineCollection) {
        (activity as? MainActivity)?.openOnlineCollection(c)
    }

    private fun openDetail(type: String, key: String, playlistId: Long) {
        startActivity(
            Intent(requireContext(), DetailActivity::class.java)
                .putExtra("type", type).putExtra("key", key).putExtra("playlist_id", playlistId)
        )
    }

    override fun onDestroyView() {
        _b = null
        super.onDestroyView()
    }
}
