package com.gusi.music.local.library

import com.gusi.music.local.model.LyricLine
import kotlin.math.max

/** 本地 LRC 歌词解析：支持一行多个时间戳、[mm:ss.xx] / [mm:ss]、毫秒与微秒小数。 */
object LyricParser {

    private val TAG = Regex("\\[(\\d{1,3}):(\\d{1,2})(?:[.:](\\d{1,3}))?\\]")
    private val META = Regex("^\\[(?:ti|ar|al|by|offset|length):.*\\]$", RegexOption.IGNORE_CASE)

    fun parse(text: String): List<LyricLine> {
        val out = ArrayList<LyricLine>()
        text.lineSequence().forEach { raw ->
            val line = raw.trim()
            if (line.isEmpty() || META.matches(line)) return@forEach
            val tags = TAG.findAll(line).toList()
            if (tags.isEmpty()) return@forEach
            val content = TAG.replace(line, "").trim()
            tags.forEach { m ->
                val min = m.groupValues[1].toLong()
                val sec = m.groupValues[2].toLong()
                val frac = m.groupValues[3]
                val millis = when {
                    frac.isEmpty() -> 0L
                    frac.length == 1 -> frac.toLong() * 100
                    frac.length == 2 -> frac.toLong() * 10
                    else -> frac.toLong()
                }
                out.add(LyricLine(min * 60_000 + sec * 1000 + millis, content))
            }
        }
        return out.sortedBy { it.timeMs }
    }

    /** 二分查找当前进度对应的歌词行下标；无歌词返回 -1。 */
    fun indexAt(lines: List<LyricLine>, positionMs: Long): Int {
        if (lines.isEmpty()) return -1
        var lo = 0
        var hi = lines.lastIndex
        var ans = -1
        while (lo <= hi) {
            val mid = (lo + hi) ushr 1
            if (lines[mid].timeMs <= max(0L, positionMs)) {
                ans = mid
                lo = mid + 1
            } else {
                hi = mid - 1
            }
        }
        return ans
    }
}
