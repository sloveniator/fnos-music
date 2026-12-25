package com.gusi.music.local.online

import com.gusi.music.local.db.Database
import com.gusi.music.local.model.Track
import org.json.JSONObject
import java.util.concurrent.Callable
import java.util.concurrent.CompletionService
import java.util.concurrent.ExecutorCompletionService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** 在线音乐统一取数层：解析缓存 + 内置/第三方并发竞速 + 坏端点熔断，避免切歌等待。 */
object OnlineRepository {

    data class Resolved(val url: String, val headers: String, val via: String)

    fun enabledBuiltins(db: Database): List<String> {
        val enabled = db.onlineSources().filter { it.enabled }.map { it.id }.toSet()
        return BuiltinSources.SOURCES.filter { it.id in enabled }.map { it.id }
    }

    fun enabledJsSources(db: Database): List<Database.OnlineSourceRow> =
        db.onlineSources().filter { it.enabled && it.kind == "js" && it.script.length > 100 }

    /** 单曲搜索：内置源并行聚合 + 跨源去重（对齐网页端「全源搜索」）。 */
    fun searchSongs(db: Database, keyword: String, page: Int, size: Int): OnlineSearchPage {
        val all = ArrayList<OnlineSong>()
        var total = 0
        for (source in enabledBuiltins(db)) {
            val r = runCatching { BuiltinSources.searchSongs(source, keyword, page, size) }.getOrNull()
            if (r != null) { all.addAll(r.songs); total += r.total }
        }
        return OnlineSearchPage(OnlineMerge.dedupeSongs(all), total, size, all.size >= size)
    }

    fun searchOneSource(db: Database, source: String, type: String, keyword: String, page: Int, size: Int): OnlineSearchPage {
        if (source == "all") return searchSongs(db, keyword, page, size)
        return when (type) {
            "song" -> runCatching { BuiltinSources.searchSongs(source, keyword, page, size) }.getOrDefault(OnlineSearchPage())
            else -> runCatching { BuiltinSources.searchCollections(source, type, keyword, page, size) }.getOrDefault(OnlineSearchPage())
        }
    }

    fun collectionDetail(db: Database, source: String, type: String, id: String): Pair<OnlineCollection, List<OnlineSong>>? =
        runCatching { BuiltinSources.collectionDetail(source, type, id) }.getOrNull()

    fun boards(db: Database): List<Pair<String, String>> =
        if ("wy" in enabledBuiltins(db)) BuiltinSources.WY_BOARDS else emptyList()

    fun boardList(db: Database, bid: String, limit: Int = 100): OnlineSearchPage =
        runCatching { BuiltinSources.boardList("wy", bid, limit) }.getOrDefault(OnlineSearchPage())

    fun recPlaylists(db: Database, limit: Int = 12): List<OnlineCollection> {
        val out = ArrayList<OnlineCollection>()
        for (s in enabledBuiltins(db)) {
            if (out.size >= limit) break
            runCatching { out.addAll(BuiltinSources.recPlaylists(s, limit - out.size)) }
        }
        return out
    }

    fun importUrl(db: Database, url: String): Pair<OnlineCollection, List<OnlineSong>> = BuiltinSources.importUrl(url)

    private fun remain(deadline: Long): Long =
        (deadline - System.currentTimeMillis()).coerceIn(300L, OnlineResolvePolicy.PROBE_TIMEOUT_MS)

    private fun resultHeaders(referer: String): String =
        if (referer.isBlank()) "[]" else headersJson(mapOf("Referer" to referer))

    /**
     * 解析可播直链：
     *  ① TTL 180s 缓存命中直接返回，切歌/重播不再重复探活；
     *  ② 内置与已启用且未熔断的第三方 JS 源并发竞速，首个探活通过者立即胜出；
     *  ③ 整体预算 10s，单个候选探活 ≤2s，连续失败的脚本/Host 进入冷却，避免坏端点各占满超时。
     */
    fun resolve(db: Database, song: OnlineSong): Resolved {
        PlayUrlCache.get(song.source, song.id)?.let { return Resolved(it.url, it.headers, it.via) }
        val deadline = System.currentTimeMillis() + OnlineResolvePolicy.RESOLVE_BUDGET_MS
        val ref = BuiltinSources.streamReferer(song.source)
        val audioExt = if (song.source == "soda") "m4a" else ""
        val jsRows = enabledJsSources(db)
        val pool = Executors.newFixedThreadPool(minOf(1 + jsRows.size, 1 + OnlineResolvePolicy.MAX_PARALLEL_JS))
        val cs: CompletionService<Resolved> = ExecutorCompletionService(pool)
        var tasks = 0

        if (song.source in enabledBuiltins(db)) {
            tasks++
            cs.submit(Callable {
                val builtin = BuiltinSources.playUrl(song.source, song.id)
                if (!Http.probeAudio(builtin, ref, remain(deadline), audioExt)) {
                    SourceHealth.endpoints.recordFailure(SourceHealth.hostKey(builtin))
                    throw IllegalStateException("内置直链探活失败：${song.source}")
                }
                Resolved(builtin, resultHeaders(ref), "内置:${song.source}")
            })
        }

        val info = buildMusicInfo(song)
        for (row in jsRows) {
            val jk = SourceHealth.jsKey(row.id)
            if (SourceHealth.endpoints.isCooling(jk)) continue
            if (tasks >= 1 + OnlineResolvePolicy.MAX_PARALLEL_JS) break
            val ctx = AppContext.get() ?: continue
            tasks++
            cs.submit(Callable {
                val rt = JsSourceRuntime(ctx)
                try {
                    val meta = OnlineMerge.parseScriptMeta(row.script)
                    if (!rt.boot(row.script, row.id, meta, minOf(OnlineResolvePolicy.JS_BOOT_TIMEOUT_MS, remain(deadline)))) {
                        throw IllegalStateException("脚本启动失败")
                    }
                    val caps = rt.sources ?: throw IllegalStateException("未注册 inited")
                    val cap = caps.optJSONObject("wy") ?: caps.optJSONObject("kw") ?: caps.optJSONObject(song.source)
                        ?: throw IllegalStateException("不支持该源")
                    val actions = cap.optJSONArray("actions")?.let { arr -> (0 until arr.length()).map { arr.optString(it) } }.orEmpty()
                    if ("musicUrl" !in actions && "getMusicUrl" !in actions) throw IllegalStateException("不支持 musicUrl")
                    val answer = rt.invoke(row.id, "musicUrl", info, minOf(OnlineResolvePolicy.JS_INVOKE_TIMEOUT_MS, remain(deadline)))
                        ?: throw IllegalStateException("脚本解析超时")
                    val payload = runCatching { JSONObject(answer) }.getOrNull() ?: throw IllegalStateException("返回非 JSON")
                    if (payload.optBoolean("ok") == false) throw IllegalStateException("脚本返回失败")
                    val url = payload.optString("data").ifBlank { payload.toString() }
                    if (!url.startsWith("http") || !Http.probeAudio(url, ref, remain(deadline), audioExt)) {
                        throw IllegalStateException("第三方直链不可用")
                    }
                    Resolved(url, resultHeaders(ref), "第三方:${row.name}")
                } catch (e: Exception) {
                    SourceHealth.endpoints.recordFailure(jk)
                    throw e
                } finally {
                    rt.shutdown()
                }
            })
        }
        try {
            if (tasks == 0) throw IllegalStateException("暂无可用数据源")
            while (System.currentTimeMillis() < deadline) {
                val f = cs.poll(maxOf(1L, deadline - System.currentTimeMillis()), TimeUnit.MILLISECONDS) ?: break
                val r = runCatching { f.get() }.getOrNull()
                if (r != null) {
                    if (r.via.startsWith("第三方:")) {
                        val name = r.via.removePrefix("第三方:")
                        jsRows.firstOrNull { it.name == name }?.let {
                            SourceHealth.endpoints.recordSuccess(SourceHealth.jsKey(it.id))
                        }
                    }
                    PlayUrlCache.put(song.source, song.id, r.url, r.headers, r.via)
                    return r
                }
            }
            throw IllegalStateException("暂无可用播放直链，可检查网络或在设置中更新第三方音源")
        } finally {
            pool.shutdownNow()
        }
    }

    /** 播放失败：清直链缓存并给坏 Host 记一次失败，避免重播/切歌反复命中坏地址。 */
    fun invalidatePlayUrl(source: String, id: String, failedUrl: String = "") {
        PlayUrlCache.invalidate(source, id)
        if (failedUrl.startsWith("http")) SourceHealth.endpoints.recordFailure(SourceHealth.hostKey(failedUrl))
    }

    /** 后台预热下一首：静默解析并写入缓存，失败不影响当前播放。 */
    fun prefetch(db: Database, song: OnlineSong) {
        runCatching { resolve(db, song) }
    }

    /** 从已入库曲目还原在线曲目信息（用于 pending:// 惰性解析与预热）。 */
    fun songFromTrack(t: Track): OnlineSong? {
        val parts = t.sourceKey.split(':', limit = 2)
        if (parts.size != 2 || parts[0].isBlank() || parts[1].isBlank()) return null
        return OnlineSong(
            source = parts[0], id = parts[1],
            name = t.displayTitle, singer = t.displayArtist, album = t.displayAlbum,
            durationMs = t.durationMs, pic = t.pic, rate = t.rate,
        )
    }

    /** 按洛雪 userApi 协议构造 musicInfo，供第三方 JS 源解析。 */
    fun buildMusicInfo(song: OnlineSong): JSONObject = JSONObject().apply {
        put("id", song.id)
        put("name", song.name)
        put("singer", song.singer)
        put("album", song.album)
        put("duration", song.durationMs / 1000)
        put("source", song.source)
        put("rid", song.id)
        put("songId", song.id)
        put("songmid", song.id)
        put("hash", song.id)
        put("copyrightId", song.id)
        put("albumId", "")
        put("pic", song.pic)
        put("interval", song.durationMs)
        song.raw.keys().forEach { k -> if (!has(k)) put(k, song.raw.opt(k)) }
    }

    fun lyric(db: Database, song: OnlineSong, resolvedVia: String = ""): OnlineLyric {
        if (song.source in enabledBuiltins(db)) {
            val r = runCatching { BuiltinSources.lyric(song.source, song.id) }.getOrDefault(OnlineLyric())
            if (r.lrc.isNotBlank()) return r
        }
        if (resolvedVia.startsWith("第三方:")) {
            for (row in enabledJsSources(db)) {
                val jk = SourceHealth.jsKey(row.id)
                if (SourceHealth.endpoints.isCooling(jk)) continue
                val ctx = AppContext.get() ?: break
                val rt = JsSourceRuntime(ctx)
                try {
                    if (!rt.boot(row.script, row.id, OnlineMerge.parseScriptMeta(row.script), 3000)) continue
                    val answer = rt.invoke(row.id, "getLyric", JSONObject().put("musicInfo", buildMusicInfo(song)), 4000) ?: continue
                    val d = runCatching { JSONObject(answer).optJSONObject("data") }.getOrNull() ?: continue
                    val lrc = d.optString("lyric").ifBlank { d.optString("lrc") }
                    if (lrc.isNotBlank()) {
                        SourceHealth.endpoints.recordSuccess(jk)
                        return OnlineLyric(lrc, d.optString("tlyric"))
                    }
                } finally {
                    rt.shutdown()
                }
            }
        }
        return OnlineLyric()
    }

    fun headersJson(map: Map<String, String>): String {
        val arr = org.json.JSONArray()
        map.forEach { (k, v) -> arr.put(org.json.JSONArray().put(k).put(v)) }
        return arr.toString()
    }
}

/** 全局 Application Context 引用，供后台取数层创建隐藏 JS 沙箱。 */
object AppContext {
    @Volatile
    private var ctx: android.content.Context? = null
    fun bind(c: android.content.Context) { ctx = c.applicationContext }
    fun get(): android.content.Context? = ctx
}
