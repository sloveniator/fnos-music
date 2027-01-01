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

    data class Resolved(
        val url: String,
        val headers: String,
        val via: String,
        val complete: Boolean = true,
        val totalBytes: Long? = null,
    )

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
        // 第十四轮聚合：单曲/专辑/歌单/歌手恒为全平台综合召回+去重，不按平台分区搜索
        if (source == "all") {
            if (type == "song") return searchSongs(db, keyword, page, size)
            val all = ArrayList<OnlineCollection>()
            var total = 0
            for (s in enabledBuiltins(db)) {
                val r = runCatching { BuiltinSources.searchCollections(s, type, keyword, page, size) }.getOrNull()
                if (r != null) { all.addAll(r.collections); total += r.total }
            }
            val seen = HashSet<String>()
            val deduped = all.filter { seen.add(it.source + "|" + it.type + "|" + it.id) }
            return OnlineSearchPage(collections = deduped, total = total, size = size, hasMore = all.size >= size)
        }
        return when (type) {
            "song" -> runCatching { BuiltinSources.searchSongs(source, keyword, page, size) }.getOrDefault(OnlineSearchPage())
            else -> runCatching { BuiltinSources.searchCollections(source, type, keyword, page, size) }.getOrDefault(OnlineSearchPage())
        }
    }

    /** 第十四轮聚合广场：全平台歌单交错混合（每源一批、轮流取），不再单平台广场。 */
    fun recPlaylistsAggregated(db: Database, batch: Int, size: Int = 24): List<OnlineCollection> {
        val per = maxOf(6, size / 2)
        val groups = recPlaylistsBySource(db, per).map { it.second }
        val seen = HashSet<String>()
        val out = ArrayList<OnlineCollection>()
        var i = 0
        while (out.size < size) {
            var progressed = false
            for (g in groups) {
                if (i < g.size) {
                    progressed = true
                    val c = g[i]
                    if (seen.add(c.source + "|" + c.id)) out.add(c)
                    if (out.size >= size) break
                }
            }
            if (!progressed) break
            i++
        }
        return out
    }

    /** 保留真实异常供 UI 区分「能力不支持」与「网络/解析失败」。 */
    fun collectionDetail(db: Database, source: String, type: String, id: String): Pair<OnlineCollection, List<OnlineSong>>? =
        BuiltinSources.collectionDetail(source, type, id)

    fun boards(db: Database): List<Pair<String, String>> =
        if ("wy" in enabledBuiltins(db)) BuiltinSources.WY_BOARDS else emptyList()

    data class BoardItem(
        val id: String,
        val name: String,
        val subtitle: String,
        val kind: String,
        val source: String,
        val query: String = "",
    )

    data class BoardSection(val title: String, val items: List<BoardItem>)

    data class BoardGroup(
        val source: String,
        val platformName: String,
        val official: Boolean,
        val capabilityNote: String,
        val sections: List<BoardSection>,
    )

    /** 网易云官方榜分类与更新节奏：把扁平 17 项变为有信息量的分组目录。 */
    private val WY_BOARD_CATEGORIES: List<Pair<String, List<Triple<String, String, String>>>> = listOf(
        "官方热榜" to listOf(
            Triple("19723756", "飙升榜", "每小时更新 · 热度上升最快"),
            Triple("3778678", "热歌榜", "每日更新 · 全站播放最热"),
            Triple("3779629", "新歌榜", "每日更新 · 最近上线新歌"),
            Triple("2884035", "原创榜", "每日更新 · 原创音乐作品"),
            Triple("2250011882", "抖音榜", "每日更新 · 短视频热歌"),
        ),
        "语种与风格" to listOf(
            Triple("745956260", "韩语榜", "每日更新 · 韩语流行"),
            Triple("1978921795", "电音榜", "每日更新 · 电子舞曲"),
            Triple("71384707", "古典榜", "每日更新 · 古典音乐"),
            Triple("71385702", "ACG 榜", "每日更新 · 动漫游戏音乐"),
            Triple("5059633707", "摇滚榜", "每日更新 · 摇滚乐"),
            Triple("5059642708", "国风榜", "每日更新 · 中国风"),
            Triple("5059661515", "民谣榜", "每日更新 · 民谣"),
        ),
        "海外与国际" to listOf(
            Triple("2809513713", "欧美热歌榜", "每日更新 · 欧美热门"),
            Triple("2809577409", "欧美新歌榜", "每日更新 · 欧美新歌"),
            Triple("5059644681", "日语榜", "每日更新 · 日语音乐"),
            Triple("60198", "Billboard 榜", "每周更新 · 美国公告牌"),
            Triple("60131", "日本 Oricon 榜", "每周更新 · 日本公信榜"),
        ),
    )

    private val HOT_SEARCH_QUERIES = listOf("热歌", "流行", "经典")

    /**
     * 按平台区分排行榜内容：
     * - 网易云有可验证的官方榜单接口，按官方热榜 / 语种风格 / 海外国际分组并附更新节奏；
     * - 其它平台无公开官方榜单接口，明确标注能力边界，仅提供基于真实公开搜索的热歌入口，不伪造官方榜。
     */
    fun boardsByPlatform(db: Database, source: String): BoardGroup? {
        val enabled = enabledBuiltins(db)
        val id = source.ifBlank { "wy" }
        if (id !in enabled) return null
        val name = BuiltinSources.sourceName(id)
        if (id == "wy") {
            return BoardGroup(
                source = id,
                platformName = name,
                official = true,
                capabilityNote = "网易云音乐官方榜单 · 按更新节奏与语种风格分类",
                sections = WY_BOARD_CATEGORIES.map { (title, rows) ->
                    BoardSection(title, rows.map { (bid, bname, desc) ->
                        BoardItem(bid, bname, desc, "official", id)
                    })
                },
            )
        }
        return BoardGroup(
            source = id,
            platformName = name,
            official = false,
            capabilityNote = "$name 暂无可验证的公开官方榜单，以下为平台真实公开热歌检索",
            sections = listOf(
                BoardSection("${name} · 公开热歌", HOT_SEARCH_QUERIES.map { q ->
                    BoardItem("hot:$id:$q", q, "公开搜索实时拉取 · 非官方榜单", "hot", id, q)
                }),
            ),
        )
    }

    fun boardList(db: Database, bid: String, limit: Int = 100): OnlineSearchPage =
        if ("wy" in enabledBuiltins(db)) runCatching { BuiltinSources.boardList("wy", bid, limit) }.getOrDefault(OnlineSearchPage())
        else OnlineSearchPage()

    /** 非官方榜平台的真实公开热歌检索，结果与单曲搜索共用同一播放/下载链路。 */
    fun platformHotSongs(db: Database, source: String, query: String, limit: Int = 50): OnlineSearchPage =
        if (source in enabledBuiltins(db)) {
            runCatching { BuiltinSources.searchSongs(source, query, 1, limit) }.getOrDefault(OnlineSearchPage())
        } else OnlineSearchPage()

    private val plazaCache = java.util.concurrent.ConcurrentHashMap<String, Pair<Long, List<OnlineCollection>>>()
    private const val PLAZA_TTL = 20 * 60_000L

    /** 广场缓存（对齐服务端 plaza.ts）：减少重复请求触发网易云等平台限流，失败不写缓存。 */
    private fun cachedPlaylists(source: String, limit: Int, loader: () -> List<OnlineCollection>): List<OnlineCollection> {
        val key = "$source|$limit"
        val hit = plazaCache[key]
        if (hit != null && System.currentTimeMillis() - hit.first < PLAZA_TTL) return hit.second
        val list = runCatching(loader).getOrDefault(emptyList())
        if (list.isNotEmpty()) plazaCache[key] = System.currentTimeMillis() to list
        return list
    }

    fun recPlaylists(db: Database, limit: Int = 12): List<OnlineCollection> {
        val out = ArrayList<OnlineCollection>()
        for (s in enabledBuiltins(db)) {
            if (out.size >= limit) break
            out.addAll(cachedPlaylists(s, limit - out.size) { BuiltinSources.recPlaylists(s, limit - out.size) })
        }
        return out
    }

    /** 歌单广场按平台分组：并行取数避免单平台慢响应阻塞整页，结果仍按固定平台顺序输出。 */
    /** 清空广场缓存，供数据源变更后立即刷新歌单广场。 */
    fun clearPlazaCache() {
        plazaCache.clear()
        kgHotCache.clear()
    }

    /** 单平台广场按批次分页取数，缓存 key 含批次，支持持续加载更多歌单。 */
    fun recPlaylistsBatch(
        db: Database,
        source: String,
        batch: Int,
        size: Int = 24,
    ): Pair<BuiltinSources.SourceDef, List<OnlineCollection>>? {
        val def = BuiltinSources.SOURCES.firstOrNull {
            it.id == source && it.id in enabledBuiltins(db) && "rec-playlists" in it.abilities
        } ?: return null
        val key = "$source|batch=$batch|size=$size"
        val hit = plazaCache[key]
        val list = if (hit != null && System.currentTimeMillis() - hit.first < PLAZA_TTL) {
            hit.second
        } else {
            val loaded = runCatching { BuiltinSources.recPlaylists(def.id, size, batch) }.getOrDefault(emptyList())
            if (loaded.isNotEmpty()) plazaCache[key] = System.currentTimeMillis() to loaded
            loaded
        }
        return if (list.isEmpty()) null else def to list
    }

    private val kgHotCache = java.util.concurrent.ConcurrentHashMap<String, Pair<Long, List<OnlineSong>>>()

    /** 酷狗平台内容：真实热歌搜索结果，按批次轮换关键词；仅在酷狗已启用时取数。 */
    fun kgHotSongs(db: Database, batch: Int, size: Int = 24): List<OnlineSong> {
        if ("kg" !in enabledBuiltins(db)) return emptyList()
        val key = "batch=$batch|size=$size"
        val hit = kgHotCache[key]
        if (hit != null && System.currentTimeMillis() - hit.first < PLAZA_TTL) return hit.second
        val loaded = runCatching { BuiltinSources.kgHotSongs(batch, size) }.getOrDefault(emptyList())
        if (loaded.isNotEmpty()) kgHotCache[key] = System.currentTimeMillis() to loaded
        return loaded
    }

    /** 单平台广场：仅请求所选且已启用、具备 rec-playlists 能力的平台，复用广场缓存。 */
    fun recPlaylists(
        db: Database,
        source: String,
        limit: Int = 8,
    ): Pair<BuiltinSources.SourceDef, List<OnlineCollection>>? =
        recPlaylistsBatch(db, source, 0, limit)

    fun recPlaylistsBySource(db: Database, limitPerSource: Int = 8): List<Pair<BuiltinSources.SourceDef, List<OnlineCollection>>> {
        val enabled = BuiltinSources.SOURCES.filter { it.id in enabledBuiltins(db) }
        if (enabled.isEmpty()) return emptyList()
        val pool = Executors.newFixedThreadPool(enabled.size)
        val cs: CompletionService<Pair<BuiltinSources.SourceDef, List<OnlineCollection>>> = ExecutorCompletionService(pool)
        enabled.forEach { def ->
            cs.submit(Callable {
                def to cachedPlaylists(def.id, limitPerSource) { BuiltinSources.recPlaylists(def.id, limitPerSource) }
            })
        }
        val byId = HashMap<String, List<OnlineCollection>>()
        val deadline = System.currentTimeMillis() + 12_000L
        repeat(enabled.size) {
            val remain = deadline - System.currentTimeMillis()
            if (remain <= 0) return@repeat
            runCatching { cs.poll(remain, TimeUnit.MILLISECONDS)?.get() }.getOrNull()?.let { (def, list) ->
                byId[def.id] = list
            }
        }
        pool.shutdownNow()
        return enabled.mapNotNull { def -> byId[def.id]?.takeIf { it.isNotEmpty() }?.let { def to it } }
    }

    fun importUrl(db: Database, url: String): Pair<OnlineCollection, List<OnlineSong>> = BuiltinSources.importUrl(url)

    private fun remain(deadline: Long): Long =
        (deadline - System.currentTimeMillis()).coerceIn(300L, OnlineResolvePolicy.PROBE_TIMEOUT_MS)

    private fun resultHeaders(referer: String): String =
        if (referer.isBlank()) "[]" else headersJson(mapOf("Referer" to referer))

    /**
     * 解析可播直链：
     *  ① TTL 180s 缓存命中直接返回（片段仅缓存 30s，避免长期挡住整曲），切歌/重播不再重复探活；
     *  ② 内置与已启用且未熔断的第三方 JS 源并发竞速，按总字节与标注时长判定整曲/片段；
     *  ③ 完整整曲立即胜出；只有片段时继续等待预算内其它候选，超时取最长片段（保持可播）；
     *  ④ 整体预算 10s，单个候选探活 ≤2s，连续失败的脚本/Host 进入冷却，避免坏端点各占满超时。
     */
    fun resolve(db: Database, song: OnlineSong): Resolved {
        PlayUrlCache.get(song.source, song.id)?.let { return Resolved(it.url, it.headers, it.via, it.complete) }
        val deadline = System.currentTimeMillis() + OnlineResolvePolicy.RESOLVE_BUDGET_MS
        val ref = BuiltinSources.streamReferer(song.source)
        val audioExt = if (song.source == "soda") "m4a" else ""
        val jsRows = enabledJsSources(db)
        val pool = Executors.newFixedThreadPool(minOf(1 + jsRows.size, 1 + OnlineResolvePolicy.MAX_PARALLEL_JS))
        val cs: CompletionService<Resolved> = ExecutorCompletionService(pool)
        var tasks = 0

        val enabled = enabledBuiltins(db)
        if (song.source in enabled) {
            tasks++
            cs.submit(Callable {
                val builtin = BuiltinSources.playUrl(song.source, song.id)
                val probe = Http.probeAudioDetail(builtin, ref, remain(deadline), audioExt, song.durationMs)
                if (!probe.ok) {
                    SourceHealth.endpoints.recordFailure(SourceHealth.hostKey(builtin))
                    throw IllegalStateException("内置直链探活失败：${song.source}")
                }
                Resolved(
                    builtin, resultHeaders(ref), "内置:${song.source}",
                    complete = probe.state != AudioCompleteness.State.INCOMPLETE,
                    totalBytes = probe.totalBytes,
                )
            })
        }

        // 酷狗公开直链端点实测失效：按「歌名|歌手」在其他已启用源找同曲并解析其直链，
        // 避免酷狗搜索结果全部无法播放；无同曲仍继续走第三方 JS 源竞速。
        if (song.source == "kg" && song.name.isNotBlank()) {
            tasks++
            cs.submit(Callable {
                val alt = findSameSong(db, song, enabled)
                    ?: throw IllegalStateException("酷狗内置直链不可用，且未找到同曲其他音源")
                val r = resolve(db, alt)
                Resolved(r.url, r.headers, "同曲跨源:${BuiltinSources.sourceName(alt.source)}", r.complete, r.totalBytes)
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
                    val probe = Http.probeAudioDetail(url, ref, remain(deadline), audioExt, song.durationMs)
                    if (!url.startsWith("http") || !probe.ok) {
                        throw IllegalStateException("第三方直链不可用")
                    }
                    Resolved(
                        url, resultHeaders(ref), "第三方:${row.name}",
                        complete = probe.state != AudioCompleteness.State.INCOMPLETE,
                        totalBytes = probe.totalBytes,
                    )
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
            val previews = ArrayList<Resolved>()
            var pending = tasks
            while (System.currentTimeMillis() < deadline && pending > 0) {
                val f = cs.poll(maxOf(1L, deadline - System.currentTimeMillis()), TimeUnit.MILLISECONDS) ?: break
                pending--
                val r = runCatching { f.get() }.getOrNull() ?: continue
                if (r.via.startsWith("第三方:")) {
                    val name = r.via.removePrefix("第三方:")
                    jsRows.firstOrNull { it.name == name }?.let {
                        SourceHealth.endpoints.recordSuccess(SourceHealth.jsKey(it.id))
                    }
                }
                PlayUrlCache.put(song.source, song.id, r.url, r.headers, r.via, complete = r.complete)
                if (r.complete) return r
                previews.add(r)
            }
            // 全部候选都是试听/截断片段时保持可播，取总字节最长者；不额外提示（用户决策）。
            val best = AudioCompleteness.pickBest(
                previews,
                totalBytesOf = { it.totalBytes },
                stateOf = { AudioCompleteness.State.INCOMPLETE },
            ) ?: throw IllegalStateException("暂无可用播放直链，可检查网络或在设置中更新第三方音源")
            return best
        } finally {
            pool.shutdownNow()
        }
    }

    /** 按「歌名|歌手」在已启用内置源中找同曲（只接受非 kg 源，避免递归）。 */
    private fun findSameSong(db: Database, song: OnlineSong, enabled: List<String>): OnlineSong? {
        val target = OnlineSong.normalize(song.name) + "|" + OnlineSong.normalize(song.singer, true)
        val queries = linkedSetOf(
            if (song.singer.isBlank()) song.name else "${song.name} ${song.singer.substringBefore("、")}",
            song.name,
        )
        for (src in enabled) {
            if (src == "kg") continue
            for (q in queries) {
                val page = runCatching { BuiltinSources.searchSongs(src, q, 1, 10) }.getOrNull() ?: continue
                val primary = OnlineSong.normalize(song.name, true)
                val hit = page.songs.firstOrNull { it.mergeKey == target }
                    ?: page.songs.firstOrNull { OnlineSong.normalize(it.name, true) == primary }
                if (hit != null) return hit
            }
        }
        return null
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
        val enabled = enabledBuiltins(db)
        if (song.source in enabled) {
            val r = runCatching { BuiltinSources.lyric(song.source, song.id) }.getOrDefault(OnlineLyric())
            if (r.lrc.isNotBlank()) return r
        }
        // 酷我公开歌词通道失效、酷狗无文本 hash 时，按歌名+歌手跨源补全标准 LRC
        if (song.name.isNotBlank()) {
            val byText = runCatching {
                BuiltinSources.lyricByText(song.name, song.singer, song.durationMs, enabled)
            }.getOrDefault(OnlineLyric())
            if (byText.lrc.isNotBlank()) return byText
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
