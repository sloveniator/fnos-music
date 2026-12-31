package com.gusi.music.local.ui

import android.app.Dialog
import android.content.Context
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.widget.ArrayAdapter
import android.widget.PopupMenu
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.db.Database
import com.gusi.music.local.db.Database.Companion.PREF_DISLIKE
import com.gusi.music.local.db.Database.Companion.PREF_LIKE
import com.gusi.music.local.db.Database.Companion.PREF_NONE
import com.gusi.music.local.library.BatchOps
import com.gusi.music.local.library.Downloader
import com.gusi.music.local.model.Playlist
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
            val padV = context.resources.getDimensionPixelSize(R.dimen.space_250)
            setPadding(pad, padV, pad, padV)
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

    fun trackMenu(
        context: Context,
        track: Track,
        anchor: View,
        contextIds: List<Long>? = null,
        onMultiSelect: (() -> Unit)? = null,
        sourcePlaylistId: Long = -1L,
        onChanged: () -> Unit,
    ) {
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
                PlaybackManager.playTrack(track.id, contextIds); true
            }
            val pref = App.db.preferenceOf(track.id)
            menu.menu.add(if (pref == PREF_LIKE) "取消喜欢" else "喜欢（加入我喜欢）").setOnMenuItemClickListener {
                val liked = App.db.preferenceOf(track.id) == PREF_LIKE
                App.db.setPreference(track.id, if (liked) PREF_NONE else PREF_LIKE)
                PlaybackManager.refreshPersonalization()
                toast(context, if (liked) "已取消喜欢" else "已喜欢，将更常推荐这首歌")
                onChanged(); true
            }
            menu.menu.add(if (pref == PREF_DISLIKE) "取消不喜欢" else "不喜欢（减少推送）").setOnMenuItemClickListener {
                val disliked = App.db.preferenceOf(track.id) == PREF_DISLIKE
                App.db.setPreference(track.id, if (disliked) PREF_NONE else PREF_DISLIKE)
                PlaybackManager.refreshPersonalization()
                toast(context, if (disliked) "已取消不喜欢" else "已不喜欢，将显著减少推送这首歌")
                onChanged(); true
            }
            menu.menu.add("管理标签…").setOnMenuItemClickListener {
                tagEditorDialog(context, track, onChanged)
                true
            }
            menu.menu.add("加入歌单…").setOnMenuItemClickListener {
                val playlists = App.db.playlists().filter { !it.builtIn }
                if (playlists.isEmpty()) {
                    toast(context, "请先在「音乐库 → 我创建的歌单」新建一个歌单")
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
            if (sourcePlaylistId > 0 && sourcePlaylistId != Playlist.FAVORITE_ID) {
                menu.menu.add("从本歌单移除").setOnMenuItemClickListener {
                    App.db.removeFromPlaylist(sourcePlaylistId, listOf(track.id))
                    toast(context, "已从本歌单移除「${track.displayTitle}」")
                    onChanged()
                    true
                }
            }
            if (sourcePlaylistId > 0) {
                menu.menu.add("移到其他歌单…").setOnMenuItemClickListener {
                    val targets = App.db.playlists().filter { !it.builtIn && it.id != sourcePlaylistId }
                    if (targets.isEmpty()) {
                        toast(context, "请先在「音乐库 → 我创建的歌单」新建一个歌单")
                    } else {
                        AlertDialog.Builder(context)
                            .setTitle("移到其他歌单")
                            .setAdapter(ArrayAdapter(context, android.R.layout.simple_list_item_1, targets.map { it.name })) { _, which ->
                                val n = App.db.moveTracksBetweenPlaylists(sourcePlaylistId, targets[which].id, listOf(track.id))
                                toast(context, if (n > 0) "已移到「${targets[which].name}」" else "该曲目不在当前歌单中")
                                onChanged()
                            }
                            .show()
                    }
                    true
                }
            }
            menu.menu.add("加入播放队列").setOnMenuItemClickListener {
                PlaybackManager.appendToQueue(track.id)
                toast(context, "已加入播放队列")
                true
            }
            if (onMultiSelect != null) {
                menu.menu.add("多选（批量操作）").setOnMenuItemClickListener {
                    onMultiSelect()
                    true
                }
            }
            if (track.uri.startsWith("pending://", true)) {
                menu.menu.add("下载到本地").setOnMenuItemClickListener {
                    toast(context, "正在下载「${track.displayTitle}」…")
                    Downloader.downloadAsync(context, track.id, onProgress = {}) { r ->
                        if (r == null) toast(context, "下载失败，请检查网络或数据源")
                        else toast(context, if (r.alreadyExists) "已下载过：${r.file.name}"
                        else "已下载到「${Downloader.DOWNLOAD_FOLDER}」：${r.file.name}")
                    }
                    true
                }
            }
            if (File(track.effectiveUri.removePrefix("file://")).exists() || track.effectiveUri.startsWith("content://")) {
                menu.menu.add("移到回收站").setOnMenuItemClickListener {
                    App.db.setDeleted(listOf(track.id), true)
                    toast(context, "已移到回收站（源文件未删除）")
                    onChanged(); true
                }
            }
        }
        menu.show()
    }

    /** 歌曲标签编辑：勾选已有标签或新增自定义标签，改动立即落库并刷新随机权重。 */
    fun tagEditorDialog(context: Context, track: Track, onChanged: () -> Unit) {
        val current = App.db.ensureTrackTags(track.id).toSet()
        val all = (current + App.db.allTags().map { it.first }).distinct().toTypedArray()
        if (all.isEmpty()) {
            inputDialog(context, "新增歌曲标签", "如：爵士 / 深夜 / 运动") { value ->
                App.db.addTrackTag(track.id, value)
                PlaybackManager.refreshPersonalization()
                toast(context, "已添加标签「${value.trim().take(24)}」")
                onChanged()
            }
            return
        }
        val checked = all.map { it in current }.toBooleanArray()
        AlertDialog.Builder(context)
            .setTitle("歌曲标签 · ${track.displayTitle}")
            .setMultiChoiceItems(all, checked) { _, which, isChecked ->
                if (isChecked) App.db.addTrackTag(track.id, all[which])
                else App.db.removeTrackTag(track.id, all[which])
            }
            .setPositiveButton("新增标签") { _, _ ->
                inputDialog(context, "新增歌曲标签", "如：爵士 / 深夜 / 运动") { value ->
                    App.db.addTrackTag(track.id, value)
                    PlaybackManager.refreshPersonalization()
                    toast(context, "已添加标签「${value.trim().take(24)}」")
                    onChanged()
                }
            }
            .setNegativeButton("完成") { _, _ ->
                PlaybackManager.refreshPersonalization()
                onChanged()
            }
            .show()
    }

    /** 通用底部动作面板：列表定高 weight=1 + 独立 48dp 取消按钮，杜绝列表越界抢占点击。 */
    fun actionSheet(context: Context, title: String, labels: List<String>, onPick: (Int) -> Unit) {
        if (labels.isEmpty()) return
        val view = LayoutInflater.from(context).inflate(R.layout.dialog_action_sheet, null)
        view.findViewById<TextView>(R.id.action_sheet_title).text = title
        val list = view.findViewById<RecyclerView>(R.id.action_sheet_list)
        list.layoutManager = LinearLayoutManager(context)
        val dialog = Dialog(context).apply {
            requestWindowFeature(Window.FEATURE_NO_TITLE)
            setContentView(view)
            setCanceledOnTouchOutside(true)
            window?.let { w ->
                val lp = WindowManager.LayoutParams().apply {
                    copyFrom(w.attributes)
                    width = (context.resources.displayMetrics.widthPixels * 0.86f).toInt()
                    height = (context.resources.displayMetrics.heightPixels * 0.62f).toInt()
                    gravity = Gravity.BOTTOM
                    dimAmount = 0.6f
                }
                w.attributes = lp
            }
        }
        list.adapter = object : RecyclerView.Adapter<ActionVH>() {
            override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): ActionVH =
                ActionVH(LayoutInflater.from(parent.context).inflate(R.layout.item_action_sheet, parent, false) as TextView)

            override fun onBindViewHolder(holder: ActionVH, position: Int) {
                holder.text.text = labels[position]
                holder.text.setOnClickListener { dialog.dismiss(); onPick(position) }
            }
            override fun getItemCount(): Int = labels.size
        }
        view.findViewById<View>(R.id.action_sheet_cancel).setOnClickListener { dialog.dismiss() }
        Motion.pressable(view.findViewById(R.id.action_sheet_cancel))
        dialog.show()
        Motion.sheetEnter(view)
    }

    private class ActionVH(val text: TextView) : RecyclerView.ViewHolder(text)

    /** 批量管理动作名称（纯逻辑，供菜单与测试复用）。 */
    fun batchActionLabel(action: BatchOps.Action, selected: List<Track>, favoriteIds: Set<Long>): String {
        val active = BatchOps.active(selected)
        val trashed = BatchOps.trashed(selected)
        val downloadCount = BatchOps.downloadable(selected).size
        return when (action) {
            BatchOps.Action.DOWNLOAD -> "下载到本机（$downloadCount 首）"
            BatchOps.Action.FAVORITE_ADD -> "加入我喜欢（${active.size} 首）"
            BatchOps.Action.FAVORITE_REMOVE -> "取消喜欢（${active.count { it.id in favoriteIds }} 首）"
            BatchOps.Action.ADD_TO_PLAYLIST -> "加入歌单…（${active.size} 首）"
            BatchOps.Action.REMOVE_FROM_PLAYLIST -> "从本歌单移除（${active.size} 首）"
            BatchOps.Action.MOVE_TO_PLAYLIST -> "移到其他歌单…（${active.size} 首）"
            BatchOps.Action.APPEND_QUEUE -> "加入播放队列（${active.size} 首）"
            BatchOps.Action.TRASH -> "移到回收站（${active.count { BatchOps.isLocalFile(it) }} 首）"
            BatchOps.Action.RESTORE -> "恢复到曲库（${trashed.size} 首）"
            BatchOps.Action.PURGE -> "彻底删除（${trashed.size} 首）"
        }
    }

    /** 多选态批量操作入口：仅展示当前选择集合可用的动作。 */
    fun batchActions(context: Context, selected: List<Track>, onChanged: () -> Unit) =
        batchActions(context, selected, onChanged, -1L)

    /** 歌单上下文中的多选批量操作，额外开放移出/转移。 */
    fun batchActions(
        context: Context,
        selected: List<Track>,
        onChanged: () -> Unit,
        sourcePlaylistId: Long,
    ) {
        if (selected.isEmpty()) {
            toast(context, "请先选择歌曲")
            return
        }
        val favIds = App.db.favoriteIds()
        val actions = BatchOps.availableActions(selected, favIds, sourcePlaylistId)
        if (actions.isEmpty()) {
            toast(context, "当前所选曲目暂无可用操作")
            return
        }
        actionSheet(context, "已选 ${selected.size} 首", actions.map { batchActionLabel(it, selected, favIds) }) { idx ->
            PlaybackManager.refreshPersonalization()
            when (val act = actions[idx]) {
                BatchOps.Action.DOWNLOAD -> showBatchProgressDialog(context, selected)
                BatchOps.Action.APPEND_QUEUE -> {
                    PlaybackManager.appendToQueue(BatchOps.active(selected).map { it.id })
                    toast(context, "已加入播放队列")
                }
                BatchOps.Action.ADD_TO_PLAYLIST -> {
                    val playlists = App.db.playlists().filter { !it.builtIn }
                    if (playlists.isEmpty()) toast(context, "请先在「音乐库 → 我创建的歌单」新建一个歌单")
                    else actionSheet(context, "加入歌单", playlists.map { it.name }) { p ->
                        BatchOps.apply(App.db, act, selected, favIds, playlists[p].id)
                        toast(context, "已加入「${playlists[p].name}」")
                        onChanged()
                    }
                }
                BatchOps.Action.REMOVE_FROM_PLAYLIST -> {
                    val n = BatchOps.apply(App.db, act, selected, favIds, sourcePlaylistId = sourcePlaylistId)
                    toast(context, "已从本歌单移除 $n 首")
                    onChanged()
                }
                BatchOps.Action.MOVE_TO_PLAYLIST -> {
                    val targets = App.db.playlists().filter { !it.builtIn && it.id != sourcePlaylistId }
                    if (targets.isEmpty()) toast(context, "请先在「音乐库 → 我创建的歌单」新建一个歌单")
                    else actionSheet(context, "移到其他歌单", targets.map { it.name }) { p ->
                        val n = BatchOps.apply(App.db, act, selected, favIds, targets[p].id, sourcePlaylistId)
                        toast(context, if (n > 0) "已移到「${targets[p].name}」$n 首" else "所选曲目不在当前歌单中")
                        onChanged()
                    }
                }
                BatchOps.Action.PURGE -> AlertDialog.Builder(context)
                    .setTitle("彻底删除 ${BatchOps.trashed(selected).size} 首？")
                    .setMessage("仅从本地曲库移除记录，不会删除设备上的音频文件。")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("删除") { _, _ ->
                        val n = BatchOps.apply(App.db, act, selected, favIds)
                        toast(context, "已彻底删除 $n 首")
                        onChanged()
                    }.show()
                else -> {
                    val n = BatchOps.apply(App.db, act, selected, favIds)
                    toast(context, when (act) {
                        BatchOps.Action.FAVORITE_ADD -> "已加入我喜欢 $n 首"
                        BatchOps.Action.FAVORITE_REMOVE -> "已取消喜欢 $n 首"
                        BatchOps.Action.TRASH -> "已移到回收站 $n 首（源文件未删除）"
                        BatchOps.Action.RESTORE -> "已恢复 $n 首"
                        else -> "已完成 $n 首"
                    })
                    onChanged()
                }
            }
        }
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
