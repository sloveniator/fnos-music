package com.gusi.music.local.online

import com.gusi.music.local.db.Database
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 手机端数据源自动更新器：每次打开 APP 在后台异步执行，不阻塞界面。
 *  ① 首次进入写入 5 个内置源（kw/wy/mg/kg/soda）；
 *  ② 拉取公开音源仓库（pdone/lx-music-source）清单与脚本，按 @version 升级本地脚本；
 *  ③ 网络失败或无更新时保留现有源（与 server/src/online/auto-update.ts 兜底语义一致）。
 *
 * 清单顺序与网页端 server/src/online/source-registry.ts 对齐：
 * GitHub API tree 是权威源（jsDelivr flat API 常停留在旧 commit，实测只有 7 目录，
 * 其中 3 个 latest.js 已 404），因此 GitHub 优先、jsDelivr 兜底；同目录存在多个版本文件时
 * 与 pickLatestFile 同样择优，不局限于 latest.js。
 */
object SourceUpdater {

    private const val REPO = "pdone/lx-music-source"
    private const val BRANCH = "main"
    private const val MAX_SOURCES = 40
    private val running = AtomicBoolean(false)

    data class Result(
        val imported: Int = 0,
        val upgraded: Int = 0,
        val kept: Int = 0,
        val available: Int = 0,
        val failed: Int = 0,
        val ok: Boolean = true,
        val message: String = "",
    )

    data class RemoteItem(val dir: String, val path: String, val versionFromName: String = "")

    /** GitHub 权威树优先，jsDelivr 扁平清单兜底（对齐服务端 listRepoFiles）。 */
    fun manifestUrls(): List<String> = listOf(
        "https://api.github.com/repos/$REPO/git/trees/$BRANCH?recursive=1",
        "https://data.jsdelivr.com/v1/packages/gh/$REPO@$BRANCH?structure=flat",
    )

    fun scriptUrls(path: String): List<String> = listOf(
        "https://cdn.jsdelivr.net/gh/$REPO@$BRANCH/$path",
        "https://gcore.jsdelivr.net/gh/$REPO@$BRANCH/$path",
        "https://ghproxy.net/https://raw.githubusercontent.com/$REPO/$BRANCH/$path",
        "https://raw.githubusercontent.com/$REPO/$BRANCH/$path",
    )

    /** 纯逻辑：从 GitHub tree / jsDelivr flat 清单提取 <dir>/<file>.js，返回目录 → 脚本路径列表。 */
    fun parseManifestFiles(json: String): Map<String, List<String>> {
        val j = runCatching { JSONObject(json) }.getOrNull() ?: return emptyMap()
        val out = LinkedHashMap<String, MutableList<String>>()
        fun add(pathRaw: String) {
            val p = pathRaw.trim().trimStart('/')
            val slash = p.indexOf('/')
            if (slash <= 0 || !p.endsWith(".js", true)) return
            val dir = p.substring(0, slash)
            val file = p.substring(slash + 1)
            if (file.contains('/') || !Regex("[\\w.-]+").matches(dir)) return
            out.getOrPut(dir) { ArrayList() }.add(p)
        }
        j.optJSONArray("tree")?.let { tree ->
            for (i in 0 until tree.length()) {
                val node = tree.optJSONObject(i) ?: continue
                if (node.optString("type") == "blob" || !node.has("type")) add(node.optString("path"))
            }
        }
        j.optJSONArray("files")?.let { files ->
            for (i in 0 until files.length()) add(files.optJSONObject(i)?.optString("name").orEmpty())
        }
        return out.mapValues { it.value.distinct().sorted() }
    }

    fun parseManifestDirs(json: String): List<String> = parseManifestFiles(json).keys.sorted()

    /** 纯逻辑：同目录多版本时与网页端 pickLatestFile 同语义择优（版本号优先于 latest.js）。 */
    fun pickScriptPath(paths: List<String>): String? {
        val inDir = paths.filter { it.endsWith(".js", true) && !it.substringAfterLast('/').endsWith(".min.js", true) }
            .ifEmpty { paths }
        if (inDir.isEmpty()) return null
        val versionOf = { path: String ->
            val base = path.substringAfterLast('/').removeSuffix(".js")
            if (base.equals("latest", true)) "" else Regex("(\\d+(?:\\.\\d+)*)").find(base)?.groupValues?.get(1).orEmpty()
        }
        val latest = inDir.firstOrNull { it.substringAfterLast('/').equals("latest.js", true) }
        val best = inDir.filter { versionOf(it).isNotBlank() }
            .sortedWith { a, b -> OnlineMerge.compareVersion(versionOf(b), versionOf(a)) }
            .firstOrNull()
        if (latest != null && best != null && OnlineMerge.compareVersion(versionOf(best), versionOf(latest)) > 0) return best
        return latest ?: best ?: inDir.first()
    }

    /** 列出仓库中所有可用的候选源（供管理页展示远端清单与单独导入）。 */
    fun remoteCatalog(): List<RemoteItem> {
        val files = manifestUrls().firstNotNullOfOrNull { url ->
            runCatching { parseManifestFiles(Http.get(url, timeoutMs = 15000).body) }
                .getOrNull()?.takeIf { it.isNotEmpty() }
        } ?: return emptyList()
        return files.entries.sortedBy { it.key }.take(MAX_SOURCES).mapNotNull { (dir, paths) ->
            val path = pickScriptPath(paths) ?: return@mapNotNull null
            val base = path.substringAfterLast('/').removeSuffix(".js")
            RemoteItem(dir, path, if (base.equals("latest", true)) "" else base)
        }
    }

    /** 下载脚本判活：对齐服务端 downloadScript 的「非 HTML、非空、足量」，兼容混淆脚本（无字面 lx）。 */
    internal fun looksLikeScript(body: String): Boolean {
        if (body.length < 200) return false
        val head = body.take(200).trimStart()
        if (head.startsWith("<!doctype", true) || head.startsWith("<html", true)) return false
        return body.contains("lx") || body.contains("@name") || body.contains("@version") ||
            body.contains("registerSource") || body.contains("module.exports")
    }

    fun seedBuiltins(db: Database) {
        val existing = db.onlineSources().map { it.id }.toSet()
        BuiltinSources.SOURCES.forEach { s ->
            if (s.id !in existing) {
                db.saveOnlineSource(Database.OnlineSourceRow(
                    id = s.id, name = s.name, kind = "builtin", version = "1.0",
                    script = "", url = "", enabled = true, status = "内置可用",
                    updatedAt = System.currentTimeMillis(),
                ))
            }
        }
    }

    /** 在调用方线程执行完整更新；APP 启动时应放到后台线程。 */
    fun update(db: Database): Result {
        if (!running.compareAndSet(false, true)) return Result(ok = true, message = "更新进行中")
        try {
            seedBuiltins(db)
            val files = manifestUrls().firstNotNullOfOrNull { url ->
                runCatching { parseManifestFiles(Http.get(url, timeoutMs = 15000).body) }
                    .getOrNull()?.takeIf { it.isNotEmpty() }
            } ?: return Result(ok = false, message = "源仓库清单暂不可达，已保留现有数据源")

            var imported = 0
            var upgraded = 0
            var failed = 0
            val existing = db.onlineSources().associateBy { it.id }
            val kept = existing.size
            val candidates = files.entries.sortedBy { it.key }.take(MAX_SOURCES)
            for ((dir, paths) in candidates) {
                val path = pickScriptPath(paths) ?: continue
                val script = scriptUrls(path).firstNotNullOfOrNull { url ->
                    runCatching { Http.get(url, timeoutMs = 12000).body }
                        .getOrNull()?.takeIf { looksLikeScript(it) }
                }
                if (script == null) { failed++; continue }
                val meta = OnlineMerge.parseScriptMeta(script)
                val name = meta["name"]?.ifBlank { null } ?: dir
                val version = meta["version"].orEmpty()
                val id = "js:$dir"
                val old = existing[id]
                if (old != null && old.version == version && old.script.length == script.length) continue
                db.saveOnlineSource(Database.OnlineSourceRow(
                    id = id, name = name, kind = "js", version = version,
                    script = script, url = scriptUrls(path).first(),
                    enabled = old?.enabled ?: true,
                    status = "已更新", updatedAt = System.currentTimeMillis(),
                ))
                if (old == null) imported++ else upgraded++
            }
            val total = db.onlineSources().count { it.kind == "js" }
            val res = Result(imported, upgraded, kept, candidates.size, failed, true,
                "数据源已更新：新增 $imported、升级 $upgraded，第三方共 $total 源" +
                    (if (failed > 0) "（$failed 个暂不可下载）" else ""))
            FmEngine.clearCaches()
            db.setSetting("source_last_update", System.currentTimeMillis().toString())
            db.setSetting("source_last_result", res.message)
            return res
        } catch (e: Exception) {
            return Result(ok = false, message = "数据源更新失败：${e.message}"
                .also { db.setSetting("source_last_result", it) })
        } finally {
            running.set(false)
        }
    }

    /** 导出数据源配置（启用状态与自定义源元数据），不含脚本文本与账号凭据。 */
    fun exportConfig(db: Database): String {
        val arr = org.json.JSONArray()
        db.onlineSources().forEach { r ->
            arr.put(JSONObject().apply {
                put("id", r.id); put("name", r.name); put("kind", r.kind)
                put("version", r.version); put("url", r.url); put("enabled", r.enabled)
                put("status", r.status); put("updated_at", r.updatedAt)
            })
        }
        return JSONObject().apply {
            put("app", "gusi-music")
            put("exported_at", System.currentTimeMillis())
            put("sources", arr)
        }.toString(2)
    }

    /** 清熔断冷却、直链/广场/FM 缓存，让被限流或失效的源重新参与解析。 */
    fun clearRuntimeState() {
        SourceHealth.endpoints.clear()
        PlayUrlCache.clear()
        OnlineRepository.clearPlazaCache()
        FmEngine.clearCaches()
    }

    /** 导入远端清单中的单个源；返回导入后的名称与是否已存在同版本。 */
    fun importRemote(db: Database, item: RemoteItem): String? {
        val script = scriptUrls(item.path).firstNotNullOfOrNull { url ->
            runCatching { Http.get(url, timeoutMs = 12000).body }.getOrNull()?.takeIf { looksLikeScript(it) }
        } ?: return null
        val meta = OnlineMerge.parseScriptMeta(script)
        val id = "js:${item.dir}"
        val old = db.onlineSources().firstOrNull { it.id == id }
        val version = meta["version"].orEmpty()
        if (old != null && old.version == version && old.script.length == script.length) return old.name
        db.saveOnlineSource(Database.OnlineSourceRow(
            id = id, name = meta["name"]?.ifBlank { null } ?: item.dir, kind = "js", version = version,
            script = script, url = scriptUrls(item.path).first(),
            enabled = old?.enabled ?: true, status = "已导入", updatedAt = System.currentTimeMillis(),
        ))
        return meta["name"]?.ifBlank { null } ?: item.dir
    }
}
