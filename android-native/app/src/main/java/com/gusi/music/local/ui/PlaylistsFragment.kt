package com.gusi.music.local.ui

import android.content.Intent
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.appcompat.app.AlertDialog
import androidx.fragment.app.Fragment
import androidx.recyclerview.widget.LinearLayoutManager
import com.gusi.music.local.App
import com.gusi.music.local.databinding.FragmentPlaylistsBinding
import com.gusi.music.local.model.Playlist

class PlaylistsFragment : Fragment(), Refreshable {

    private var _b: FragmentPlaylistsBinding? = null
    private val b get() = _b!!

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        _b = FragmentPlaylistsBinding.inflate(inflater, container, false)
        b.plFavorite.setOnClickListener { openDetail("favorite", "", -1) }
        b.plRecent.setOnClickListener { openDetail("recent", "", -1) }
        b.plTrash.setOnClickListener { openDetail("trash", "", -1) }
        b.plCreate.setOnClickListener {
            Ui.inputDialog(requireContext(), "新建歌单", "歌单名称") { name ->
                val id = App.db.createPlaylist(name)
                if (id > 0) refresh() else Ui.toast(requireContext(), "同名歌单已存在")
            }
        }
        b.plList.setResponsiveColumns(requireContext(), 2)
        return b.root
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    override fun refresh() {
        if (_b == null) return
        val stats = App.db.stats()
        b.plFavoriteCount.text = "${App.db.favoriteIds().size} 首"
        b.plRecentCount.text = "${App.db.recentTracks(100).size} 首"
        b.plTrashCount.text = "${stats.trashCount} 首"
        val custom = App.db.playlists().filter { !it.builtIn }
        val cards = custom.map { CardAdapter.CardItem(it.name, "${App.db.tracksOfPlaylist(it.id).size} 首") }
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
