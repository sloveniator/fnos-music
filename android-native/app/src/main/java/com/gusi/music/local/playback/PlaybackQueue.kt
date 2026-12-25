package com.gusi.music.local.playback

import com.gusi.music.local.model.PlayMode
import kotlin.random.Random

/** 纯逻辑播放队列：顺序 / 单曲循环 / 随机，与 Web 端播放模式语义一致。 */
class PlaybackQueue(
    private val order: MutableList<Long> = mutableListOf(),
    var index: Int = -1,
    var mode: PlayMode = PlayMode.SEQUENTIAL,
) {
    val size: Int get() = order.size
    val ids: List<Long> get() = order.toList()
    val currentId: Long? get() = if (index in order.indices) order[index] else null

    /** 向前预看第 offset 首（1=下一首），供预热直链解析。 */
    fun peek(offset: Int = 1): Long? = (index + offset).takeIf { it in order.indices }?.let { order[it] }

    fun set(items: Collection<Long>, startIndex: Int = 0, newMode: PlayMode = mode) {
        order.clear()
        order.addAll(items.distinct())
        mode = newMode
        index = when {
            order.isEmpty() -> -1
            mode == PlayMode.SHUFFLE -> 0
            else -> startIndex.coerceIn(0, order.lastIndex)
        }
    }

    fun moveTo(id: Long): Boolean {
        val i = order.indexOf(id)
        if (i < 0) return false
        index = i
        return true
    }

    fun next(auto: Boolean = true): Long? {
        if (order.isEmpty()) return null
        if (auto && mode == PlayMode.LOOP_ONE) return currentId
        if (mode == PlayMode.SHUFFLE && order.size > 1) {
            val others = order.indices.filter { it != index }
            index = others[Random.nextInt(others.size)]
            return currentId
        }
        index = if (index + 1 < order.size) index + 1 else if (auto && mode == PlayMode.SEQUENTIAL) -1 else 0
        return currentId
    }

    /** 播放失败时强制前进：单曲循环也不原地重试同一坏地址，避免堵队列。 */
    fun nextForError(): Long? {
        if (order.isEmpty()) return null
        if (mode == PlayMode.SHUFFLE && order.size > 1) {
            val others = order.indices.filter { it != index }
            index = others[Random.nextInt(others.size)]
            return currentId
        }
        index = if (index + 1 < order.size) index + 1 else -1
        return currentId
    }

    fun prev(): Long? {
        if (order.isEmpty()) return null
        index = if (index <= 0) order.lastIndex else index - 1
        return currentId
    }

    fun add(ids: Collection<Long>) {
        val existing = order.toSet()
        ids.distinct().filter { it !in existing }.forEach { order.add(it) }
        if (index == -1 && order.isNotEmpty()) index = 0
    }

    fun removeAt(i: Int): Long? {
        if (i !in order.indices) return null
        val removed = order.removeAt(i)
        when {
            order.isEmpty() -> index = -1
            i < index -> index--
            i == index -> index = minOf(index, order.lastIndex)
        }
        return removed
    }
}
