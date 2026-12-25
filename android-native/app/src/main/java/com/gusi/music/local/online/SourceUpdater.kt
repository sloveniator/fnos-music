package com.gusi.music.local.online

import com.gusi.music.local.db.Database
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 手机端数据源自动更新器：每次打开 APP 在后台异步执行，不阻塞界面。
 *  ① 首次进入写入 5 个内置源（kw/wy/mg/kg/soda）；
 *  ② 拉取公开音源仓库（pdone/lx-music-source）清单与 latest.js，按 @version 升级本地脚本；
 *  ③ 网络失败或无更新时保留现有源（与 server/src/online/auto-update.ts 兜底语义一致）。
 */
object SourceUpdater {

    private const val REPO = "pdone/lx-music-source"
    private const val BRANCH = "main"
    private const val MAX_SOURCES = 10
    private val running = AtomicBoolean(false)

    data class Result(
        val imported: Int = 0,
        val upgraded: Int = 0,
        val kept: Int = 0,
        val ok: Boolean = true,
        val message: String = "",
    )

    fun manifestUrls(): List<String> = listOf(
        "https://data.jsdelivr.com/v1/packages/gh/$REPO@$BRANCH?structure=flat",
        "https://api.github.com/repos/$REPO/git/trees/$BRANCH?recursive=1",
    )

    fun scriptUrls(dir: String): List<String> = listOf(
        "https://cdn.jsdelivr.net/gh/$REPO@$BRANCH/$dir/latest.js",
        "https://gcore.jsdelivr.net/gh/$REPO@$BRANCH/$dir/latest.js",
        "https://ghproxy.net/https://raw.githubusercontent.com/$REPO/$BRANCH/$dir/latest.js",
        "https://raw.githubusercontent.com/$REPO/$BRANCH/$dir/latest.js",
    )

    /** 纯逻辑：从 jsDelivr flat / GitHub tree 清单里提取 <dir>/latest.js 的目录名。 */
    fun parseManifestDirs(json: String): List<String> {
        val j = runCatching { JSONObject(json) }.getOrNull() ?: return emptyList()
        val out = LinkedHashSet<String>()
        val files = j.optJSONArray("files")
        if (files != null) for (i in 0 until files.length()) {
            val name = files.optJSONObject(i)?.optString("name").orEmpty().trimStart('/')
            val m = Regex("^([\\w.-]+)/latest\\.js$").find(name)
            if (m != null) out.add(m.groupValues[1])
        }
        val tree = j.optJSONArray("tree")
        if (tree != null) for (i in 0 until tree.length()) {
            val path = tree.optJSONObject(i)?.optString("path").orEmpty().trimStart('/')
            val m = Regex("^([\\w.-]+)/latest\\.js$").find(path)
            if (m != null) out.add(m.groupValues[1])
        }
        return out.toList()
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
            val dirs = manifestUrls().firstNotNullOfOrNull { url ->
                runCatching { parseManifestDirs(Http.get(url, timeoutMs = 12000).body).take(MAX_SOURCES) }.getOrNull()?.takeIf { it.isNotEmpty() }
            } ?: return Result(ok = false, message = "源仓库清单暂不可达，已保留现有数据源")

            var imported = 0
            var upgraded = 0
            val existing = db.onlineSources().associateBy { it.id }
            val kept = existing.size
            for (dir in dirs) {
                val id = "js:$dir"
                val script = scriptUrls(dir).firstNotNullOfOrNull { url ->
                    runCatching { Http.get(url, timeoutMs = 12000).body }.getOrNull()?.takeIf { it.length > 200 && it.contains("lx") }
                } ?: continue
                val meta = OnlineMerge.parseScriptMeta(script)
                val name = meta["name"]?.ifBlank { null } ?: dir
                val version = meta["version"].orEmpty()
                val old = existing[id]
                if (old != null && old.version == version && old.script.length == script.length) continue
                db.saveOnlineSource(Database.OnlineSourceRow(
                    id = id, name = name, kind = "js", version = version,
                    script = script, url = scriptUrls(dir).first(),
                    enabled = old?.enabled ?: true,
                    status = "已更新", updatedAt = System.currentTimeMillis(),
                ))
                if (old == null) imported++ else upgraded++
            }
            val res = Result(imported, upgraded, kept, true, "数据源已更新：新增 $imported、升级 $upgraded")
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
}
