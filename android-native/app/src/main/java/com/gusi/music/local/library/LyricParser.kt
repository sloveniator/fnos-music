package com.gusi.music.local.library

import com.gusi.music.local.model.LyricLine
import com.gusi.music.local.model.LyricWord
import kotlin.math.max

/**
 * 本地 LRC / 酷我 lrcx 逐字歌词解析（第十一轮，LenoMusic 吸收批次一）。
 * 参考 LenoMusic（Apache-2.0）逐字口径独立实现：`<x,y>` 按整份 `[kuwo:N]`
 * 标度解码（N 八进制，a=v/10、b=v%10；起点 ms=|x+y|/(a*2)，时长 ms=|x-y|/(b*2)）；
 * `<0,0>` 打头行是译文，并到上一句尾（译文并行保留）；脏数据逐句校验
 * （相对/绝对两路任一成立采用，都不成立整句丢弃逐字退回逐行），绝不报错。
 * 与服务端 server/src/online/word-lyric.ts 同口径。
 */
object LyricParser {

    private val TAG = Regex("\\[(\\d{1,3}):(\\d{1,2})(?:[.:](\\d{1,3}))?\\]")
    private val META = Regex("^\\[(?:ti|ar|al|by|offset|length):.*\\]$", RegexOption.IGNORE_CASE)
    private val KUWO = Regex("\\[kuwo:([0-7]+)\\]")

    private class RawWord(val startSec: Double, val endSec: Double, val offset: Int, val length: Int)
    private class RawLine(val timeMs: Long, val text: String, val words: List<RawWord>)

    fun parse(text: String): List<LyricLine> {
        if (text.isBlank()) return emptyList()
        val scale = kuwoScale(text)
        val raw = ArrayList<RawLine>()
        text.lineSequence().forEach { rawLine ->
            val line = rawLine.trim()
            if (line.isEmpty() || META.matches(line)) return@forEach
            val headTags = ArrayList<MatchResult>()
            var pos = 0
            while (true) {
                val m = TAG.find(line, pos) ?: break
                if (m.range.first != pos) break
                headTags.add(m)
                pos = m.range.last + 1
            }
            if (headTags.isEmpty()) return@forEach
            val rest = line.substring(pos)
            // 剥逐字标签 + 收字起点/行内偏移
            val plain = StringBuilder()
            val words = ArrayList<RawWord>()
            var curStart = -1.0
            var curEnd = -1.0
            var zeroLead = false
            var seenTag = false
            var i = 0
            while (i < rest.length) {
                if (rest[i] == '<') {
                    val j = rest.indexOf('>', i + 1)
                    if (j < 0) {
                        if (curStart >= 0) words.add(RawWord(curStart, curEnd, plain.length, 1))
                        plain.append('<')
                        i++
                    } else {
                        val tag = rest.substring(i + 1, j).trim()
                        if (!seenTag && tag.split(",").firstOrNull()?.trim() == "0") zeroLead = true
                        seenTag = true
                        val w = parseWordTag(tag, scale)
                        if (w != null) { curStart = w.first; curEnd = w.first + w.second }
                        i = j + 1
                    }
                } else {
                    if (curStart >= 0) words.add(RawWord(curStart, curEnd, plain.length, 1))
                    plain.append(rest[i])
                    i++
                }
            }
            val leadTrim = plain.length - plain.toString().trimStart().length
            val content = plain.toString().trim()
            if (content.isEmpty()) return@forEach
            if (zeroLead && raw.isNotEmpty()) {
                val last = raw[raw.lastIndex]
                raw[raw.lastIndex] = RawLine(last.timeMs, last.text + "  " + content, last.words)
                return@forEach
            }
            val adjWords = words.mapNotNull { w ->
                val off = w.offset - leadTrim
                if (off < 0 || off >= content.length) null else RawWord(w.startSec, w.endSec, off, w.length)
            }
            headTags.forEach { m ->
                val min = m.groupValues[1].toLong()
                val sec = m.groupValues[2].toLong()
                val frac = m.groupValues[3]
                val millis = when {
                    frac.isEmpty() -> 0L
                    frac.length == 1 -> frac.toLong() * 100
                    frac.length == 2 -> frac.toLong() * 10
                    else -> frac.toLong()
                }
                raw.add(RawLine(min * 60_000 + sec * 1000 + millis, content, adjWords))
            }
        }
        val sorted = raw.sortedBy { it.timeMs }
        return sorted.mapIndexed { idx, ln -> LyricLine(ln.timeMs, ln.text, validateWords(sorted, idx)) }
    }

    /** 逐句校验：相对/绝对两路任一成立采用（先判绝对防翻倍），都不成立整句丢弃。 */
    private fun validateWords(lines: List<RawLine>, idx: Int): List<LyricWord> {
        val ln = lines[idx]
        if (ln.words.isEmpty()) return emptyList()
        val lineSec = ln.timeMs / 1000.0
        var nextSec = lineSec + 30.0
        for (j in idx + 1 until lines.size) {
            if (lines[j].words.isNotEmpty()) { nextSec = lines[j].timeMs / 1000.0; break }
        }
        val dur = max(0.3, nextSec - lineSec)
        val starts = ArrayList<Double>()
        var mx = Double.NEGATIVE_INFINITY
        for (w in ln.words) { mx = max(mx, w.startSec); starts.add(mx) }
        val first = starts.first()
        val span = starts.last() - first
        val limFirst = max(2.0, dur * 1.3 + 0.8)
        val limSpan = max(1.5, dur * 1.6 + 1.0)
        val abs = first >= lineSec - 0.35 && first <= lineSec + limFirst && span <= limSpan
        val rel = first <= limFirst && span <= limSpan
        if (!abs && !rel) return emptyList()
        val base = if (abs) 0.0 else lineSec
        return ln.words.mapIndexed { k, w ->
            LyricWord(
                ((base + starts[k]) * 1000).toLong(),
                ((base + starts[k] + max(0.0, w.endSec - w.startSec)) * 1000).toLong(),
                w.offset, w.length,
            )
        }
    }

    private fun kuwoScale(text: String): Pair<Int, Int> {
        val m = KUWO.find(text) ?: return 1 to 1
        val v = m.groupValues[1].toIntOrNull(8) ?: return 1 to 1
        if (v <= 0) return 1 to 1
        val a = v / 10
        val b = v % 10
        return if (a == 0 || b == 0) 1 to 1 else a to b
    }

    /** 单个逐字标签内层 x,y → (起点秒, 时长秒)；认不出 null。 */
    private fun parseWordTag(tag: String, scale: Pair<Int, Int>): Pair<Double, Double>? {
        val parts = tag.split(",")
        if (parts.size < 2) return null
        val xa = parts[0].trim()
        val tm = Regex("^(\\d{1,3}):(\\d{1,2})(?:[.:](\\d{1,3}))?$").find(xa)
        if (tm != null) {
            val frac = tm.groupValues[3].padEnd(3, '0').take(3).toDoubleOrNull()?.div(1000) ?: 0.0
            return (tm.groupValues[1].toDouble() * 60 + tm.groupValues[2].toDouble() + frac) to 0.0
        }
        val x = xa.toLongOrNull() ?: return null
        val y = parts[1].trim().toLongOrNull() ?: 0L
        val a = if (scale.first > 0) scale.first else 1
        val b = if (scale.second > 0) scale.second else 1
        return (kotlin.math.abs(x + y).toDouble() / (a * 2) / 1000) to
            (kotlin.math.abs(x - y).toDouble() / (b * 2) / 1000)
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
