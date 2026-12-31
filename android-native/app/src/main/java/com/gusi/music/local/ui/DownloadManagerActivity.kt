package com.gusi.music.local.ui

import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.databinding.ActivityDownloadManagerBinding
import com.gusi.music.local.library.DownloadTasks
import com.gusi.music.local.library.Downloader
import com.gusi.music.local.playback.PlaybackManager

/** 下载管理器：集中查看进行中/失败任务与已下载到本地的歌曲，失败任务可点行重试。 */
class DownloadManagerActivity : AppCompatActivity() {

    private lateinit var b: ActivityDownloadManagerBinding
    private val handler = Handler(Looper.getMainLooper())
    private var lastTaskSig = ""
    private var lastDoneSig = ""
    private val refresh = object : Runnable {
        override fun run() {
            if (isDestroyed || isFinishing) return
            render()
            handler.postDelayed(this, 1200L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        Skin.apply(this)
        super.onCreate(savedInstanceState)
        b = ActivityDownloadManagerBinding.inflate(layoutInflater)
        setContentView(b.root)
        Motion.pageEnter(b.root)
        b.dmBack.setOnClickListener { finish() }
    }

    override fun onResume() {
        super.onResume()
        handler.removeCallbacks(refresh)
        render()
        handler.postDelayed(refresh, 1200L)
    }

    override fun onPause() {
        handler.removeCallbacks(refresh)
        super.onPause()
    }

    private fun render() {
        val done = App.db.allTracks().filter {
            it.folder == Downloader.DOWNLOAD_FOLDER || it.sourceKey.startsWith("download:", true)
        }
        b.dmSummary.text = "已下载 ${done.size} 首 · 保存位置：「${Downloader.DOWNLOAD_FOLDER}」"
        b.dmDoneCount.text = "已下载歌曲（${done.size}）"

        val tasks = DownloadTasks.snapshot().filter { it.status != DownloadTasks.Status.SUCCESS }.take(8)
        val taskSig = tasks.joinToString("|") { "${it.trackId}:${it.status}:${it.progress}" }
        b.dmActiveHint.text = if (tasks.isEmpty()) "暂无进行中的下载任务" else "点击失败任务可重新下载"
        if (taskSig != lastTaskSig) {
            lastTaskSig = taskSig
            b.dmActiveList.removeAllViews()
            tasks.forEach { t ->
                val text = if (t.status == DownloadTasks.Status.RUNNING) "${t.title} · ${t.progress}%"
                else "${t.title} · ${t.message.ifBlank { "下载失败" }}（点击重试）"
                b.dmActiveList.addView(TextView(this).apply {
                    this.text = text
                    textSize = resources.getDimension(R.dimen.text_body) / resources.displayMetrics.scaledDensity
                    setTextColor(if (t.status == DownloadTasks.Status.FAILED) Skin.resolve(this@DownloadManagerActivity, R.color.danger)
                    else Skin.resolve(this@DownloadManagerActivity, R.color.text_main))
                    gravity = Gravity.CENTER_VERTICAL
                    val pad = resources.getDimensionPixelSize(R.dimen.card_gap)
                    setPadding(pad, pad / 2, pad, pad / 2)
                    minimumHeight = (48 * resources.displayMetrics.density).toInt()
                    setBackgroundResource(R.drawable.bg_setting_row_press)
                    isClickable = true
                    isFocusable = true
                    if (t.status == DownloadTasks.Status.FAILED) {
                        setOnClickListener {
                            isEnabled = false
                            Downloader.downloadAsync(this@DownloadManagerActivity, t.trackId) {}
                        }
                    }
                    layoutParams = android.widget.LinearLayout.LayoutParams(
                        android.widget.LinearLayout.LayoutParams.MATCH_PARENT,
                        android.widget.LinearLayout.LayoutParams.WRAP_CONTENT
                    ).apply { bottomMargin = resources.getDimensionPixelSize(R.dimen.card_gap) / 2 }
                })
            }
        }

        val doneSig = done.joinToString(",") { it.id.toString() }
        if (doneSig != lastDoneSig) {
            lastDoneSig = doneSig
            val ids = done.map { it.id }
            b.dmList.adapter = TrackAdapter(done,
                onItemClick = { i -> PlaybackManager.playTrack(done[i].id, ids) },
                onMoreClick = { i -> Ui.trackMenu(this, done[i], b.dmList.anchorAt(i)) { render() } },
            )
        }
    }
}
