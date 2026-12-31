package com.gusi.music.local.ui

import android.app.Dialog
import android.content.Context
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.widget.ProgressBar
import android.widget.TextView
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.gusi.music.local.R
import com.gusi.music.local.library.BatchDownloader
import com.gusi.music.local.library.BatchOps
import com.gusi.music.local.library.Downloader
import com.gusi.music.local.model.Track

/** 批量下载进度反馈：进度条 + 计数 + 当前曲目 + 逐项状态 + 失败重试。 */
class BatchProgressDialog(context: Context, private val tracks: List<Track>) {

    private val view = LayoutInflater.from(context).inflate(R.layout.dialog_batch_progress, null)
    private val summary: TextView = view.findViewById(R.id.batch_progress_summary)
    private val bar: ProgressBar = view.findViewById(R.id.batch_progress_bar)
    private val current: TextView = view.findViewById(R.id.batch_progress_current)
    private val list: RecyclerView = view.findViewById(R.id.batch_progress_list)
    private val retry: TextView = view.findViewById(R.id.batch_progress_retry)
    private val close: TextView = view.findViewById(R.id.batch_progress_close)
    private val adapter = StatusAdapter()
    private var state = BatchDownloader.State(BatchOps.downloadable(tracks).map { BatchDownloader.Item(it.id, it.displayTitle) })
    private var job: BatchDownloader.Job? = null

    private val dialog = Dialog(context).apply {
        requestWindowFeature(Window.FEATURE_NO_TITLE)
        setContentView(view)
        setCanceledOnTouchOutside(false)
        window?.let { w ->
            val lp = WindowManager.LayoutParams().apply {
                copyFrom(w.attributes)
                width = (context.resources.displayMetrics.widthPixels * 0.90f).toInt()
                height = (context.resources.displayMetrics.heightPixels * 0.68f).toInt()
                gravity = Gravity.CENTER
                dimAmount = 0.65f
            }
            w.attributes = lp
        }
        setOnCancelListener { job?.cancel() }
    }

    init {
        list.layoutManager = LinearLayoutManager(context)
        list.adapter = adapter
        close.setOnClickListener {
            if (!state.isFinished) job?.cancel()
            dialog.dismiss()
        }
        retry.setOnClickListener { job?.retryFailed() }
        render(state)
    }

    fun start(): BatchProgressDialog {
        job = BatchDownloader.start(view.context, tracks) { render(it) }
        dialog.show()
        Motion.sheetEnter(view)
        return this
    }

    fun render(s: BatchDownloader.State) {
        state = s
        summary.text = "已完成 ${s.done} / ${s.total} · 成功 ${s.succeeded} · 失败 ${s.failed}"
        bar.progress = s.percent
        current.text = when {
            s.isFinished && s.failed == 0 -> "全部下载完成，已保存到「${Downloader.DOWNLOAD_FOLDER}」"
            s.isFinished -> "完成 ${s.succeeded} 首，失败 ${s.failed} 首，可重试失败项"
            s.runningTitle.isNotBlank() -> "正在下载：${s.runningTitle}"
            else -> "排队中…"
        }
        retry.visibility = if (s.failed > 0) View.VISIBLE else View.GONE
        close.text = if (s.isFinished) "关闭" else "取消"
        adapter.submit(s.items)
    }

    fun dismiss() = dialog.dismiss()

    private class StatusAdapter : RecyclerView.Adapter<StatusVH>() {
        private var items = emptyList<BatchDownloader.Item>()
        fun submit(next: List<BatchDownloader.Item>) {
            items = next
            notifyDataSetChanged()
        }
        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): StatusVH =
            StatusVH(LayoutInflater.from(parent.context).inflate(R.layout.item_batch_status, parent, false))

        override fun onBindViewHolder(holder: StatusVH, position: Int) {
            val it = items[position]
            val ctx = holder.itemView.context
            holder.mark.text = when (it.status) {
                BatchDownloader.Status.SUCCESS -> "✓"
                BatchDownloader.Status.FAILED -> "!"
                BatchDownloader.Status.RUNNING -> "›"
                BatchDownloader.Status.WAITING -> "·"
            }
            holder.mark.setTextColor(Skin.resolve(ctx, when (it.status) {
                BatchDownloader.Status.SUCCESS -> R.color.ok
                BatchDownloader.Status.FAILED -> R.color.danger
                BatchDownloader.Status.RUNNING -> R.color.accent2
                BatchDownloader.Status.WAITING -> R.color.muted
            }))
            holder.title.text = it.title
            holder.status.text = when (it.status) {
                BatchDownloader.Status.SUCCESS -> "已完成"
                BatchDownloader.Status.FAILED -> "失败 · ${it.message}"
                BatchDownloader.Status.RUNNING -> "下载中"
                BatchDownloader.Status.WAITING -> if (it.message.isBlank()) "等待中" else it.message
            }
            holder.status.setTextColor(ctx.getColor(if (it.status == BatchDownloader.Status.FAILED) R.color.danger else R.color.muted))
        }
        override fun getItemCount(): Int = items.size
    }

    private class StatusVH(v: View) : RecyclerView.ViewHolder(v) {
        val mark: TextView = v.findViewById(R.id.batch_item_mark)
        val title: TextView = v.findViewById(R.id.batch_item_title)
        val status: TextView = v.findViewById(R.id.batch_item_status)
    }
}

fun showBatchProgressDialog(context: Context, tracks: List<Track>) {
    BatchProgressDialog(context, tracks).start()
}
