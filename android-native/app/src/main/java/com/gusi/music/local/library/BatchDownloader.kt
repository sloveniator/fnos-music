package com.gusi.music.local.library

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.gusi.music.local.App
import com.gusi.music.local.db.Database
import com.gusi.music.local.model.Track
import java.util.Collections
import kotlin.concurrent.thread

/** 批量下载任务编排：逐项状态、进度汇总、失败重试与安全取消。 */
object BatchDownloader {

    enum class Status { WAITING, RUNNING, SUCCESS, FAILED }

    data class Item(
        val trackId: Long,
        val title: String,
        val status: Status = Status.WAITING,
        val message: String = "",
    )

    data class State(val items: List<Item>, val runningId: Long = -1L) {
        val total: Int get() = items.size
        val done: Int get() = items.count { it.status == Status.SUCCESS || it.status == Status.FAILED }
        val succeeded: Int get() = items.count { it.status == Status.SUCCESS }
        val failed: Int get() = items.count { it.status == Status.FAILED }
        val percent: Int get() = if (total == 0) 0 else (done * 100 / total).coerceIn(0, 100)
        val runningTitle: String get() = items.firstOrNull { it.trackId == runningId }?.title.orEmpty()
        val failedIds: List<Long> get() = items.filter { it.status == Status.FAILED }.map { it.trackId }
        val isFinished: Boolean get() = total == 0 || done == total
    }

    class Job internal constructor(
        private val appCtx: Context,
        private val db: Database,
        private val tracks: List<Track>,
        private val listener: (State) -> Unit,
    ) {
        private val items = Collections.synchronizedList(tracks.map { Item(it.id, it.displayTitle) }.toMutableList())
        private val main = Handler(Looper.getMainLooper())
        private var worker: Thread? = null
        @Volatile private var cancelled = false

        fun snapshot(): State = synchronized(items) { State(items.toList()) }

        fun start() {
            runIndices(items.indices.toList())
        }

        fun retryFailed() {
            val failed = synchronized(items) {
                items.mapIndexedNotNull { i, it -> if (it.status == Status.FAILED) i else null }
            }
            if (failed.isEmpty()) return
            synchronized(items) {
                failed.forEach { i -> items[i] = items[i].copy(status = Status.WAITING, message = "") }
            }
            publish(-1L)
            runIndices(failed)
        }

        fun cancel() {
            cancelled = true
        }

        fun isRunning(): Boolean = worker?.isAlive == true

        private fun runIndices(indices: List<Int>) {
            if (indices.isEmpty()) return
            cancelled = false
            worker = thread(name = "batch-download") {
                for (i in indices) {
                    if (cancelled) break
                    val t = tracks[i]
                    synchronized(items) { items[i] = items[i].copy(status = Status.RUNNING, message = "") }
                    publish(t.id)
                    val result = runCatching { Downloader.download(appCtx, db, t.id) }.getOrNull()
                    if (cancelled) {
                        synchronized(items) { items[i] = items[i].copy(status = Status.WAITING, message = "已取消") }
                        break
                    }
                    val ok = result != null
                    synchronized(items) {
                        items[i] = items[i].copy(
                            status = if (ok) Status.SUCCESS else Status.FAILED,
                            message = if (ok) "已完成" else "直链失效或网络异常",
                        )
                    }
                    publish(-1L)
                }
                if (!cancelled) publish(-1L)
            }
        }

        private fun publish(runningId: Long) {
            val snap = synchronized(items) { State(items.toList(), runningId) }
            main.post { listener(snap) }
        }
    }

    fun start(context: Context, tracks: List<Track>, listener: (State) -> Unit): Job? {
        val targets = BatchOps.downloadable(tracks)
        if (targets.isEmpty()) return null
        return Job(context.applicationContext, App.db, targets, listener).also { it.start() }
    }
}
