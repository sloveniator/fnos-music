package com.gusi.music.local.ui

import android.content.Context
import android.view.View
import android.widget.ArrayAdapter
import android.widget.PopupMenu
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.db.Database
import com.gusi.music.local.model.Track
import com.gusi.music.local.playback.PlaybackManager
import java.io.File
import java.util.Locale

object Ui {
    fun time(ms: Long): String {
        val total = maxOf(0L, ms / 1000)
        return String.format(Locale.ROOT, "%d:%02d", total / 60, total % 60)
    }

    fun size(bytes: Long): String = when {
        bytes >= 1024 * 1024 * 1024 -> String.format(Locale.ROOT, "%.2f GB", bytes / 1073741824.0)
        bytes >= 1024 * 1024 -> String.format(Locale.ROOT, "%.1f MB", bytes / 1048576.0)
        else -> String.format(Locale.ROOT, "%.0f KB", bytes / 1024.0)
    }

    fun toast(context: Context, msg: String) {
        Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
    }

    fun inputDialog(context: Context, title: String, hint: String, onOk: (String) -> Unit) {
        val edit = android.widget.EditText(context).apply {
            this.hint = hint
            setTextColor(context.getColor(R.color.text_main))
            setHintTextColor(context.getColor(R.color.muted))
            val pad = context.resources.getDimensionPixelSize(R.dimen.dialog_padding)
            setPadding(pad, 20, pad, 20)
        }
        AlertDialog.Builder(context)
            .setTitle(title)
            .setView(edit)
            .setNegativeButton("取消", null)
            .setPositiveButton("确定") { _, _ ->
                val name = edit.text.toString().trim()
                if (name.isNotEmpty()) onOk(name)
            }
            .show()
    }

    fun trackMenu(context: Context, track: Track, anchor: View, onChanged: () -> Unit) {
        val menu = PopupMenu(context, anchor)
        if (track.deleted) {
            menu.menu.add("恢复").setOnMenuItemClickListener {
                App.db.setDeleted(listOf(track.id), false); onChanged(); true
            }
            menu.menu.add("彻底删除").setOnMenuItemClickListener {
                AlertDialog.Builder(context)
                    .setTitle("彻底删除")
                    .setMessage("仅从本地曲库移除记录，不会删除设备上的音频文件。")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("删除") { _, _ ->
                        App.db.setDeleted(listOf(track.id), false)
                        App.db.emptyTrashFor(listOf(track.id))
                        onChanged()
                    }.show()
                true
            }
        } else {
            menu.menu.add("立即播放").setOnMenuItemClickListener {
                PlaybackManager.playTrack(track.id); true
            }
            menu.menu.add(if (App.db.isFavorite(track.id)) "取消喜欢" else "加入我喜欢").setOnMenuItemClickListener {
                val added = App.db.toggleFavorite(track.id)
                toast(context, if (added) "已加入我喜欢" else "已取消喜欢")
                onChanged(); true
            }
            menu.menu.add("加入歌单…").setOnMenuItemClickListener {
                val playlists = App.db.playlists().filter { !it.builtIn }
                if (playlists.isEmpty()) {
                    toast(context, "请先在「歌单」页新建一个歌单")
                } else {
                    AlertDialog.Builder(context)
                        .setTitle("加入歌单")
                        .setAdapter(ArrayAdapter(context, android.R.layout.simple_list_item_1, playlists.map { it.name })) { _, which ->
                            App.db.addToPlaylist(playlists[which].id, listOf(track.id))
                            toast(context, "已加入「${playlists[which].name}」")
                            onChanged()
                        }
                        .show()
                }
                true
            }
            menu.menu.add("加入播放队列").setOnMenuItemClickListener {
                PlaybackManager.appendToQueue(track.id)
                toast(context, "已加入播放队列")
                true
            }
            if (File(track.uri.removePrefix("file://")).exists() || track.uri.startsWith("content://")) {
                menu.menu.add("移到回收站").setOnMenuItemClickListener {
                    App.db.setDeleted(listOf(track.id), true)
                    toast(context, "已移到回收站（源文件未删除）")
                    onChanged(); true
                }
            }
        }
        menu.show()
    }
}

fun androidx.recyclerview.widget.RecyclerView.anchorAt(position: Int): View =
    findViewHolderForAdapterPosition(position)?.itemView ?: this

/** 扩展：只彻底删除指定曲目，不影响回收站其它项目。 */
fun Database.emptyTrashFor(ids: List<Long>) {
    writableDatabase.beginTransaction()
    try {
        ids.chunked(400).forEach { chunk ->
            val marks = chunk.joinToString(",") { "?" }
            val args = chunk.map { it.toString() }.toTypedArray()
            writableDatabase.delete("playlist_items", "track_id IN ($marks)", args)
            writableDatabase.delete("tracks", "id IN ($marks)", args)
        }
        writableDatabase.setTransactionSuccessful()
    } finally {
        writableDatabase.endTransaction()
    }
}
