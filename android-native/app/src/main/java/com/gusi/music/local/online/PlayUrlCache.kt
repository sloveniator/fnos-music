package com.gusi.music.local.online

import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * 解析结果缓存 + 失效端点熔断（对齐网页端 index.ts / user-source.ts 的根因修复）。
 *
 * 问题根因：
 *  1) 同一 (source,id) 每次播放/切歌都重走内置解析 + 全部脚本 + 每候选长超时探活；
 *  2) 长期失效的第三方脚本/坏 CDN Host 仍被每首歌全量并发调用，各占满超时预算。
 *
 * 对策：直链 TTL 180s 缓存（上游拒绝即失效）；脚本/Host 连续失败达阈值进入冷却，
 * 成功立即清零恢复，避免一次网络抖动被放大成长期降级。
 */
object OnlineResolvePolicy {
    const val RESOLVE_BUDGET_MS = 10_000L
    const val PROBE_TIMEOUT_MS = 2_000L
    const val MAX_PARALLEL_JS = 4
    const val JS_BOOT_TIMEOUT_MS = 4_000L
    const val JS_INVOKE_TIMEOUT_MS = 5_000L
    const val CIRCUIT_FAIL_THRESHOLD = 3
    const val CIRCUIT_COOLDOWN_MS = 5 * 60_000L
    const val HOST_COOLDOWN_MS = 60_000L
}

object PlayUrlCache {

    data class Entry(val url: String, val headers: String, val via: String, val at: Long, val complete: Boolean = true)

    private const val TTL_MS = 180_000L
    /** 试听/截断片段只做短缓存，过期后重解析争取整曲，但不阻塞重播。 */
    private const val PREVIEW_TTL_MS = 30_000L
    private const val MAX_ENTRIES = 300
    private val map = ConcurrentHashMap<String, Entry>()
    private val seq = AtomicInteger()

    fun key(source: String, id: String): String = "$source|$id"

    fun get(source: String, id: String, now: Long = System.currentTimeMillis()): Entry? {
        val k = key(source, id)
        val e = map[k] ?: return null
        val ttl = if (e.complete) TTL_MS else PREVIEW_TTL_MS
        if (now - e.at >= ttl) { map.remove(k, e); return null }
        return e
    }

    @Synchronized
    fun put(
        source: String, id: String, url: String, headers: String, via: String,
        now: Long = System.currentTimeMillis(), complete: Boolean = true,
    ) {
        val k = key(source, id)
        map[k] = Entry(url, headers, via, now, complete)
        if (map.size > MAX_ENTRIES) {
            map.entries.sortedBy { it.value.at }.take(map.size - MAX_ENTRIES).forEach { map.remove(it.key) }
        }
    }

    fun invalidate(source: String, id: String) {
        map.remove(key(source, id))
    }

    fun clear() = map.clear()
    fun size(): Int = map.size
}

/** 纯逻辑：连续失败熔断 / 成功即刻恢复。与网络解耦，便于单测覆盖。 */
class EndpointHealth(private val nowMs: () -> Long = { System.currentTimeMillis() }) {

    private data class State(var fails: Int = 0, var until: Long = 0L)

    private val states = ConcurrentHashMap<String, State>()
    private val cooldownOf: (String) -> Long = { key ->
        when {
            key.startsWith("host:") -> OnlineResolvePolicy.HOST_COOLDOWN_MS
            key.startsWith("js:") -> OnlineResolvePolicy.CIRCUIT_COOLDOWN_MS
            else -> OnlineResolvePolicy.CIRCUIT_COOLDOWN_MS
        }
    }

    fun isCooling(key: String, now: Long = nowMs()): Boolean {
        val s = states[key] ?: return false
        if (s.until <= now) {
            if (s.until > 0) states.remove(key)
            return false
        }
        return true
    }

    fun recordFailure(key: String, now: Long = nowMs()): Int {
        val s = states.computeIfAbsent(key) { State() }
        synchronized(s) {
            if (s.until > 0 && s.until <= now) { s.fails = 0; s.until = 0 }
            s.fails++
            if (s.fails >= OnlineResolvePolicy.CIRCUIT_FAIL_THRESHOLD) {
                s.until = now + cooldownOf(key)
            }
            return s.fails
        }
    }

    fun recordSuccess(key: String) {
        states.remove(key)
    }

    fun failures(key: String): Int = states[key]?.fails ?: 0
    fun coolingCount(now: Long = nowMs()): Int = states.values.count { it.until > now }
    fun clear() = states.clear()

    /** 清理过期冷却态，避免长时间运行后状态无限增长。 */
    fun prune(now: Long = nowMs()) {
        states.entries.removeIf { it.value.until in 1 until now }
    }
}

object SourceHealth {
    val endpoints = EndpointHealth()

    fun jsKey(id: String): String = "js:$id"
    fun hostKey(url: String): String = runCatching {
        val u = java.net.URL(url)
        "host:${u.host.lowercase()}"
    }.getOrDefault("host:unknown")
}
