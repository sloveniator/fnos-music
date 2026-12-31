package com.gusi.music.local.ui

import android.os.Bundle
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.recyclerview.widget.LinearLayoutManager
import com.gusi.music.local.App
import com.gusi.music.local.databinding.ActivityWebdavBinding
import com.gusi.music.local.model.Track
import com.gusi.music.local.playback.PlaybackManager
import com.gusi.music.local.webdav.WebDavClient
import kotlin.concurrent.thread

/** WebDAV 远程文件夹浏览、刮削索引与播放。 */
class WebDavActivity : AppCompatActivity(), Refreshable {

    private lateinit var b: ActivityWebdavBinding
    private var accountId = -1L
    private var startPath = ""
    private var tracks = emptyList<Track>()

    override fun onCreate(savedInstanceState: Bundle?) {
        Skin.apply(this)
        super.onCreate(savedInstanceState)
        Fullscreen.apply(this)
        b = ActivityWebdavBinding.inflate(layoutInflater)
        setContentView(b.root)
        Motion.pageEnter(b.root)
        accountId = intent.getLongExtra("account_id", -1L)
        val account = App.db.webDavAccounts().firstOrNull { it.id == accountId }
        if (account == null) {
            Ui.toast(this, "WebDAV 账号不存在")
            finish()
            return
        }
        b.wdTitle.text = account.name
        b.wdBack.setOnClickListener { finish() }
        b.wdFolders.setOnClickListener { pickRemoteFolder(account) }
        b.wdScrape.setOnClickListener { scrape(account) }
        b.wdRefresh.setOnClickListener { loadTracks(account) }
        b.wdList.layoutManager = LinearLayoutManager(this)
        loadTracks(account)
    }

    /** 逐级浏览 WebDAV 目录，选择刮削起点（ cultivating 子文件夹也可）。 */
    private fun pickRemoteFolder(account: com.gusi.music.local.db.Database.WebDavAccount) {
        var path = startPath
        fun show() {
            Ui.toast(this, "正在读取 $path …")
            thread {
                val r = runCatching { WebDavClient.list(account, path) }.getOrNull()
                runOnUiThread {
                    if (r == null) {
                        Ui.toast(this, "读取目录失败，请检查地址/账号/网络")
                        return@runOnUiThread
                    }
                    val dirs = r.filter { it.isDir }.map { it.path }
                    val labels = arrayOf("✓ 选择当前目录（${path.ifBlank { "/" }}）") +
                        dirs.map { "📁 $it" }.toTypedArray()
                    AlertDialog.Builder(this)
                        .setTitle("选择远程文件夹")
                        .setItems(labels) { _, which ->
                            if (which == 0) {
                                startPath = path
                                scrape(account)
                            } else {
                                path = if (path.isBlank()) dirs[which - 1] else "$path/${dirs[which - 1]}"
                                show()
                            }
                        }
                        .setNegativeButton("取消", null)
                        .show()
                }
            }
        }
        show()
    }

    private fun scrape(account: com.gusi.music.local.db.Database.WebDavAccount) {
        b.wdStatus.text = "正在刮削远程文件夹 ${startPath.ifBlank { "/" }} …"
        thread {
            val r = runCatching { WebDavClient.scrape(account, startPath) }.getOrNull()
            runOnUiThread {
                if (r == null) {
                    b.wdStatus.text = "刮削失败：检查 WebDAV 地址与账号"
                    Ui.toast(this, "刮削失败")
                    return@runOnUiThread
                }
                loadTracks(account)
                Ui.toast(this, "已索引 ${r.second} 条远程条目（${r.first} 个目录）")
            }
        }
    }

    private fun loadTracks(account: com.gusi.music.local.db.Database.WebDavAccount) {
        thread {
            val entries = App.db.webDavIndex(accountId)
            val list = WebDavClient.indexedTracks(account, entries)
            App.db.deleteWebDavTracks(accountId)
            App.db.upsertTracks(list)
            val saved = entries.filter { !it.isDir && WebDavClient.isAudio(it.name) }.mapNotNull {
                App.db.findBySourceKey("webdav:${accountId}:${it.path}")
            }
            runOnUiThread {
                tracks = saved
                b.wdStatus.text = "已索引 ${saved.size} 首远程曲目 · 起点：${startPath.ifBlank { "/" }}"
                b.wdList.adapter = TrackAdapter(saved,
                    onItemClick = { i -> PlaybackManager.playTrack(saved[i].id, saved.map { x -> x.id }) },
                    onMoreClick = { i -> PlaybackManager.appendToQueue(saved[i].id); Ui.toast(this, "已加入播放队列") },
                )
            }
        }
    }

    override fun refresh() {
        App.db.webDavAccounts().firstOrNull { it.id == accountId }?.let { loadTracks(it) }
    }
}
