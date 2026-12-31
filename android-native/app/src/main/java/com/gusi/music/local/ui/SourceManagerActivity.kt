package com.gusi.music.local.ui

import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.Switch
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.databinding.ActivitySourceManagerBinding
import com.gusi.music.local.db.Database
import com.gusi.music.local.library.Scanner
import com.gusi.music.local.online.BuiltinSources
import com.gusi.music.local.online.FmEngine
import com.gusi.music.local.online.Http
import com.gusi.music.local.online.OnlineMerge
import com.gusi.music.local.online.OnlineRepository
import com.gusi.music.local.online.PlayUrlCache
import com.gusi.music.local.online.SourceHealth
import com.gusi.music.local.online.SourceUpdater
import java.io.File
import kotlin.concurrent.thread

/** 在线数据源管理：内置平台逐源启停与检测、第三方音源单一列表（导入/更新/启停/删除）、诊断维护。 */
class SourceManagerActivity : AppCompatActivity() {

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density + 0.5f).toInt()

    private lateinit var b: ActivitySourceManagerBinding
    private var catalog = emptyList<SourceUpdater.RemoteItem>()
    private val probeResults = HashMap<String, String>()

    override fun onCreate(savedInstanceState: Bundle?) {
        Skin.apply(this)
        super.onCreate(savedInstanceState)
        Fullscreen.apply(this)
        b = ActivitySourceManagerBinding.inflate(layoutInflater)
        setContentView(b.root)
        Motion.pageEnter(b.root)
        b.smBack.setOnClickListener { finish() }
        b.smUpdate.setOnClickListener { updateSources() }
        b.smAddJs.setOnClickListener { addJsSource() }
        b.smImportAll.setOnClickListener { importAll() }
        b.smExportConfig.setOnClickListener { exportConfig() }
        b.smResetRuntime.setOnClickListener { resetRuntime() }
        b.smRestoreDefaults.setOnClickListener { restoreDefaults() }
        b.smFilter.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) { render() }
        })
        render()
        loadCatalog()
    }

    private fun keyword(): String = b.smFilter.text.toString().trim().lowercase()

    private fun matches(vararg fields: String?): Boolean {
        val q = keyword()
        if (q.isBlank()) return true
        return fields.any { !it.isNullOrBlank() && it.lowercase().contains(q) }
    }

    private fun installedByDir(): Map<String, Database.OnlineSourceRow> =
        App.db.onlineSources().filter { it.kind == "js" }
            .associateBy { "js:" + it.id.removePrefix("js:") }

    private fun render() {
        val enabled = OnlineRepository.enabledBuiltins(App.db).toSet()
        val jsRows = App.db.onlineSources().filter { it.kind == "js" }
        val enabledJs = jsRows.count { it.enabled }
        val last = App.db.getSetting("source_last_result", "尚未更新")
        val lastAt = App.db.getSetting("source_last_update", "")
        val time = lastAt.toLongOrNull()?.let {
            java.text.SimpleDateFormat("MM-dd HH:mm", java.util.Locale.CHINA).format(it)
        } ?: "未执行"
        b.smSummary.text = "内置 ${enabled.size}/${BuiltinSources.SOURCES.size} 源 · 第三方 ${enabledJs}/${jsRows.size} 源 · 上次 $time：$last"
        b.smDiagStatus.text = "直链缓存 ${PlayUrlCache.size()} 条 · 熔断冷却 ${SourceHealth.endpoints.coolingCount()} 项 · " +
            "远端清单 ${catalog.size} 个 · 已装 JS ${jsRows.size} 个"

        b.smBuiltinList.removeAllViews()
        BuiltinSources.SOURCES.forEach { def ->
            val on = def.id in enabled
            val abilities = when (def.id) {
                "kw" -> "单曲 / 专辑 / 歌单 / 歌单广场 / 详情 / 歌词"
                "wy" -> "单曲 / 榜单 / 歌单广场 / 详情 / 歌词"
                "mg" -> "单曲 / 专辑 / 歌单广场 / 详情 / 歌词"
                "soda" -> "单曲 / 歌单广场 / 详情 / 歌词 / FM 汽水频道"
                "kg" -> "单曲 / 歌词（同曲跨源播放，无公开歌单广场）"
                else -> def.abilities.joinToString(" / ")
            }
            val probe = probeResults[def.id]
            val row = sourceRow(
                title = def.name,
                sub = (if (on) "已启用" else "已停用") + " · $abilities" + (probe?.let { " · $it" } ?: ""),
                checked = on,
                onToggle = { checked ->
                    App.db.setOnlineSourceEnabled(def.id, checked)
                    FmEngine.clearCaches()
                    OnlineRepository.clearPlazaCache()
                    render()
                },
            )
            row.addView(pillButton("检测") { probeBuiltin(def) }, row.childCount - 1)
            b.smBuiltinList.addView(row)
        }
        renderCatalog(installedByDir())
    }

    private fun probeBuiltin(def: BuiltinSources.SourceDef) {
        Ui.toast(this, "正在检测「${def.name}」…")
        thread {
            val start = System.currentTimeMillis()
            val r = runCatching {
                if ("rec-playlists" in def.abilities) {
                    val found = OnlineRepository.recPlaylists(App.db, def.id, 1)
                    "✓ ${found?.second?.size ?: 0} 歌单"
                } else {
                    val page = BuiltinSources.searchSongs(def.id, "爱", 1, 1)
                    "✓ ${page.songs.size} 首"
                }
            }.getOrDefault("✗ 不可用")
            val ms = System.currentTimeMillis() - start
            probeResults[def.id] = "$r · ${ms}ms"
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                Ui.toast(this, "「${def.name}」${probeResults[def.id]}")
                render()
            }
        }
    }

    private fun refreshJs(row: Database.OnlineSourceRow) {
        Ui.toast(this, "正在更新「${row.name}」…")
        thread {
            val catalogItem = catalog.firstOrNull { "js:" + it.dir == row.id }
            val ok = if (catalogItem != null) {
                runCatching { SourceUpdater.importRemote(App.db, catalogItem) }.getOrNull() != null
            } else if (row.url.startsWith("http")) {
                val script = runCatching { Http.get(row.url, timeoutMs = 12000).body }.getOrNull()
                if (script != null && SourceUpdater.looksLikeScript(script)) {
                    val meta = OnlineMerge.parseScriptMeta(script)
                    App.db.saveOnlineSource(row.copy(
                        name = meta["name"]?.ifBlank { null } ?: row.name,
                        version = meta["version"] ?: row.version,
                        script = script, status = "已更新", updatedAt = System.currentTimeMillis(),
                    ))
                    true
                } else false
            } else false
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                Ui.toast(this, if (ok) "「${row.name}」已是最新" else "更新失败，请检查网络或 URL")
                render()
            }
        }
    }

    private fun exportConfig() {
        thread {
            try {
                val out = File(Scanner.usableExternalDir(this), "gusi-sources-config.json")
                out.writeText(SourceUpdater.exportConfig(App.db))
                runOnUiThread { Ui.toast(this, "已导出到 ${out.absolutePath}") }
            } catch (e: Exception) {
                runOnUiThread { Ui.toast(this, "导出失败：${e.message}") }
            }
        }
    }

    private fun resetRuntime() {
        SourceUpdater.clearRuntimeState()
        Ui.toast(this, "已重置熔断冷却、直链/广场/FM 缓存")
        render()
    }

    private fun restoreDefaults() {
        SourceUpdater.seedBuiltins(App.db)
        BuiltinSources.SOURCES.forEach { App.db.setOnlineSourceEnabled(it.id, true) }
        OnlineRepository.clearPlazaCache()
        Ui.toast(this, "已恢复并启用全部内置平台")
        render()
    }

    private fun loadCatalog() {
        b.smImportAll.isEnabled = false
        b.smImportAll.alpha = 0.5f
        b.smCatalogSummary.text = "正在读取公开仓库清单…"
        thread {
            catalog = runCatching { SourceUpdater.remoteCatalog() }.getOrDefault(emptyList())
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                b.smImportAll.isEnabled = catalog.isNotEmpty()
                b.smImportAll.alpha = if (catalog.isNotEmpty()) 1f else 0.5f
                b.smCatalogSummary.text = if (catalog.isEmpty()) {
                    "公开仓库清单暂不可达，已安装音源仍可正常使用"
                } else {
                    "仓库共发现 ${catalog.size} 个可用音源 · 已安装 ${installedByDir().size} 个"
                }
                render()
            }
        }
    }

    /** 远端清单与已装 JS 源按目录取并集，只渲染一次；每项可导入/更新/启停/删除。 */
    private fun renderCatalog(installedByDir: Map<String, Database.OnlineSourceRow>) {
        b.smCatalogList.removeAllViews()
        val dirs = (catalog.map { "js:" + it.dir }.toSet() + installedByDir.keys).sorted()
        val filtered = dirs.mapNotNull { dir ->
            val item = catalog.firstOrNull { "js:" + it.dir == dir }
            val local = installedByDir[dir]
            val name = local?.name ?: item?.dir ?: dir.removePrefix("js:")
            if (matches(name, dir, item?.path, item?.versionFromName, local?.name, local?.version, local?.url)) {
                Triple(dir, item, local)
            } else null
        }
        if (filtered.isEmpty()) {
            b.smCatalogList.addView(emptyHint(if (keyword().isBlank()) "暂无第三方音源，可点上方「一键导入」或「＋ 添加 URL」" else "没有匹配的音源"))
            return
        }
        filtered.forEach { (_, item, local) ->
            val remoteVer = item?.versionFromName.orEmpty()
            val diff = when {
                local == null -> "未安装"
                remoteVer.isNotBlank() && local.version.isNotBlank() &&
                    OnlineMerge.compareVersion(remoteVer, local.version) > 0 -> "可更新 → $remoteVer"
                local.enabled -> "已装 ${local.version.ifBlank { "latest" }} · 已启用"
                else -> "已装 ${local.version.ifBlank { "latest" }} · 已停用"
            }
            val v = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setBackgroundResource(R.drawable.bg_setting_row)
                setPadding(dp(12), dp(10), dp(12), dp(10))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = 8 }
                addView(LinearLayout(context).apply {
                    orientation = LinearLayout.VERTICAL
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    addView(TextView(context).apply {
                        text = local?.name ?: item?.dir ?: "自定义音源"
                        textSize = resources.getDimension(R.dimen.text_body) / resources.displayMetrics.scaledDensity
                        setTypeface(null, android.graphics.Typeface.BOLD)
                        setTextColor(getColor(R.color.text_main))
                    })
                    addView(TextView(context).apply {
                        text = item?.let { "${it.versionFromName.ifBlank { "latest" }} · ${it.path}" }
                            ?: local?.url.orEmpty()
                        textSize = resources.getDimension(R.dimen.text_sub) / resources.displayMetrics.scaledDensity
                        setTextColor(getColor(R.color.muted))
                        setPadding(0, dp(3), 0, 0)
                        maxLines = 1
                    })
                    addView(TextView(context).apply {
                        text = diff
                        textSize = resources.getDimension(R.dimen.text_sub) / resources.displayMetrics.scaledDensity
                        setTextColor(Skin.resolve(context, when {
                            diff.startsWith("可更新") -> R.color.gold
                            local == null -> R.color.accent2
                            else -> R.color.accent
                        }))
                        setPadding(0, dp(2), 0, 0)
                    })
                })
                if (local != null) {
                    addView(Switch(context).apply {
                        isChecked = local.enabled
                        setOnCheckedChangeListener { _, c ->
                            App.db.setOnlineSourceEnabled(local.id, c)
                            OnlineRepository.clearPlazaCache()
                            render()
                        }
                    })
                    addView(pillButton("更新") {
                        if (item != null) importOne(item) else refreshJs(local)
                    })
                    addView(pillButton("删") {
                        AlertDialog.Builder(this@SourceManagerActivity)
                            .setTitle("删除「${local.name}」？")
                            .setNegativeButton("取消", null)
                            .setPositiveButton("删除") { _, _ -> App.db.deleteOnlineSource(local.id); render() }
                            .show()
                    })
                } else if (item != null) {
                    addView(pillButton("导入") { importOne(item) })
                }
            }
            b.smCatalogList.addView(v)
        }
    }

    private fun importOne(item: SourceUpdater.RemoteItem) {
        Ui.toast(this, "正在导入「${item.dir}」…")
        thread {
            val name = runCatching { SourceUpdater.importRemote(App.db, item) }.getOrNull()
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                Ui.toast(this, if (name != null) "已导入/更新「$name」" else "导入失败，请检查网络")
                render()
            }
        }
    }

    private fun importAll() {
        val pending = catalog.filter { "js:" + it.dir !in installedByDir() }
        if (pending.isEmpty()) {
            Ui.toast(this, "远端可用音源均已导入，可用「一键更新」刷新已装源")
            return
        }
        Ui.toast(this, "正在导入 ${pending.size} 个未安装音源…")
        b.smImportAll.isEnabled = false
        thread {
            var ok = 0
            pending.forEach { item ->
                if (runCatching { SourceUpdater.importRemote(App.db, item) }.getOrNull() != null) ok++
            }
            SourceUpdater.clearRuntimeState()
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                b.smImportAll.isEnabled = catalog.isNotEmpty()
                Ui.toast(this, "已导入 $ok 个第三方音源")
                loadCatalog()
            }
        }
    }

    private fun emptyHint(text: String): TextView = TextView(this).apply {
        this.text = text
        textSize = resources.getDimension(R.dimen.text_row) / resources.displayMetrics.scaledDensity
        setTextColor(getColor(R.color.muted))
        setPadding(dp(4), dp(10), dp(4), dp(10))
    }

    /** 精简文字胶囊按钮，与列表信息明确区分且不占过多横向空间。 */
    private fun pillButton(label: String, onClick: () -> Unit): TextView =
        TextView(this).apply {
            text = label
            textSize = resources.getDimension(R.dimen.text_sub) / resources.displayMetrics.scaledDensity
            setTypeface(null, android.graphics.Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { marginStart = 8 }
            setTextColor(Skin.resolve(context, R.color.accent))
            setBackgroundResource(R.drawable.bg_setting_action)
            setPadding(dp(10), dp(5), dp(10), dp(5))
            isClickable = true
            isFocusable = true
            setOnClickListener { onClick() }
        }

    private fun sourceRow(title: String, sub: String, checked: Boolean, onToggle: (Boolean) -> Unit): LinearLayout {
        val pad = resources.getDimensionPixelSize(R.dimen.page_padding)
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundResource(R.drawable.bg_setting_row)
            setPadding(pad, 12, 12, 12)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = 10 }
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                addView(TextView(context).apply {
                    text = title
                    textSize = resources.getDimension(R.dimen.text_section) / resources.displayMetrics.scaledDensity
                    setTypeface(null, android.graphics.Typeface.BOLD)
                    setTextColor(getColor(R.color.text_main))
                })
                addView(TextView(context).apply {
                    text = sub
                    textSize = resources.getDimension(R.dimen.text_caption) / resources.displayMetrics.scaledDensity
                    setTextColor(getColor(R.color.muted))
                    setPadding(0, dp(4), 0, 0)
                })
            })
            addView(Switch(context).apply {
                isChecked = checked
                setOnCheckedChangeListener { _, c -> onToggle(c) }
            })
        }
    }

    /** 一键更新：刷新内置与远端清单并升级所有已安装第三方 JS 源。 */
    private fun updateSources() {
        Ui.toast(this, "正在一键更新数据源…")
        b.smUpdate.isEnabled = false
        b.smUpdate.alpha = 0.5f
        thread {
            val r = runCatching { SourceUpdater.update(App.db) }.getOrNull()
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                b.smUpdate.isEnabled = true
                b.smUpdate.alpha = 1f
                Ui.toast(this, r?.message ?: "数据源更新失败，请检查网络")
                loadCatalog()
                render()
            }
        }
    }

    private fun addJsSource() {
        Ui.inputDialog(this, "粘贴音源脚本 URL", "https://.../latest.js") { url ->
            Ui.toast(this, "正在下载脚本…")
            thread {
                val resp = runCatching { Http.get(url.trim(), timeoutMs = 12000) }.getOrNull()
                val script = resp?.body.orEmpty()
                if (resp?.ok != true || !SourceUpdater.looksLikeScript(script)) {
                    runOnUiThread { Ui.toast(this, "脚本下载失败或格式不正确") }
                    return@thread
                }
                val meta = OnlineMerge.parseScriptMeta(script)
                val id = "js:custom:" + url.trim().hashCode().toString(16)
                App.db.saveOnlineSource(
                    Database.OnlineSourceRow(
                        id, meta["name"] ?: "自定义音源", "js", meta["version"] ?: "",
                        script, url.trim(), true, "已导入", System.currentTimeMillis(),
                    )
                )
                runOnUiThread { Ui.toast(this, "已导入第三方音源"); render() }
            }
        }
    }
}
