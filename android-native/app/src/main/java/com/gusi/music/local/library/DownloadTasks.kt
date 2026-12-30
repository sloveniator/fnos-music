package com.gusi.music.local.library

import java.util.Collections

/** 下载任务状态登记：单曲下载与批量下载共用，供「下载管理器」展示进行中/失败与最近结果。 */
object DownloadTasks {

    enum class Status { RUNNING, SUCCESS, FAILED }

    data class Task(
        val trackId: Long,
        val title: String,
        val progress: Int = 0,
        val status: Status = Status.RUNNING,
        val message: String = "",
    )

    private const val MAX_ENTRIES = 80
    private val items = Collections.synchronizedList(mutableListOf<Task>())

    fun start(trackId: Long, title: String) {
        synchronized(items) {
            items.removeAll { it.trackId == trackId }
            items.add(0, Task(trackId, title))
            while (items.size > MAX_ENTRIES) items.removeAt(items.size - 1)
        }
    }

    fun progress(trackId: Long, percent: Int) {
        synchronized(items) {
            val i = items.indexOfFirst { it.trackId == trackId }
            if (i >= 0) items[i] = items[i].copy(progress = percent.coerceIn(0, 100))
        }
    }

    fun finish(trackId: Long, ok: Boolean, message: String = "") {
        synchronized(items) {
            val i = items.indexOfFirst { it.trackId == trackId }
            if (i >= 0) {
                items[i] = items[i].copy(progress = if (ok) 100 else items[i].progress,
                    status = if (ok) Status.SUCCESS else Status.FAILED, message = message)
            }
        }
    }

    fun snapshot(): List<Task> = synchronized(items) { items.toList() }
}
