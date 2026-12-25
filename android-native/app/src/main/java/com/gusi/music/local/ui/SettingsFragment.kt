package com.gusi.music.local.ui

import android.content.Intent
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.Switch
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.fragment.app.Fragment
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.databinding.FragmentSettingsBinding
import com.gusi.music.local.library.Scanner
import com.gusi.music.local.library.Importer
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.concurrent.thread

class SettingsFragment : Fragment(), Refreshable {

    private var _b: FragmentSettingsBinding? = null
    private val b get() = _b!!

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        _b = FragmentSettingsBinding.inflate(inflater, container, false)
        buildUi()
        return b.root
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    override fun refresh() {
        if (_b == null) return
        buildUi()
    }

    private fun section(title: String): LinearLayout {
        val box = LinearLayout(requireContext()).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundResource(R.drawable.bg_card)
            val lp = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
            lp.bottomMargin = 16
            layoutParams = lp
            val pad = resources.getDimensionPixelSize(R.dimen.page_padding)
            setPadding(pad, 14, pad, 14)
        }
        box.addView(TextView(requireContext()).apply {
            text = title
            setTextColor(requireColor(R.color.accent))
            textSize = 15f
            setPadding(0, 0, 0, 10)
        })
        return box
    }

    private fun requireColor(id: Int): Int = resources.getColor(id, requireContext().theme)

    private fun row(box: LinearLayout, label: String, sub: String = "", onClick: (() -> Unit)? = null) {
        val v = TextView(requireContext()).apply {
            text = if (sub.isEmpty()) label else "$label\n$sub"
            setTextColor(requireColor(R.color.text_main))
            textSize = 14f
            setPadding(4, 14, 4, 14)
            if (onClick != null) {
                setOnClickListener { onClick() }
                isClickable = true
            }
        }
        box.addView(v)
    }

    private fun buildUi() {
        b.settingsRoot.removeAllViews()
        val stats = App.db.stats()

        b.settingsRoot.addView(TextView(requireContext()).apply {
            text = "设置"
            setTextColor(requireColor(R.color.text_main))
            textSize = 20f
            setPadding(0, 0, 0, 14)
            setTypeface(null, android.graphics.Typeface.BOLD)
        })

        val lib = section("本地曲库")
        row(lib, "导入指定文件夹（含 .lrc 歌词）", "打开系统文件夹选择器，只扫描所选文件夹，不扫描全机")
        lib.getChildAt(1).setOnClickListener { (activity as? MainActivity)?.openImport() }
        row(lib, "扫描设备曲库", "读取 MediaStore 音频标签与内嵌封面")
        lib.getChildAt(2).setOnClickListener { (activity as? MainActivity)?.rescan() }
        row(lib, "曲库统计", "${stats.trackCount} 首曲目 · ${stats.playlistCount} 个歌单 · ${Ui.size(stats.totalBytes)}")
        row(lib, "文件夹导入曲目", "${App.db.importedCount()} 首 · 引用所选文件夹原文件")
        b.settingsRoot.addView(lib)

        val maint = section("整理与清理")
        row(maint, "清空回收站（${stats.trashCount} 首）", "仅移除曲库记录，不动设备音频文件") {
            if (stats.trashCount == 0) {
                Ui.toast(requireContext(), "回收站是空的")
            } else {
                AlertDialog.Builder(requireContext())
                    .setTitle("清空回收站？")
                    .setMessage("将移除 ${stats.trashCount} 条曲库记录，设备上的原始音频文件不会被删除。")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("清空") { _, _ -> App.db.emptyTrash(); refresh() }
                    .show()
            }
        }
        row(maint, "清除文件夹导入记录", "只移除导入曲库记录，不删除设备原文件") {
            AlertDialog.Builder(requireContext())
                .setTitle("清除文件夹导入记录？")
                .setMessage("删除后可通过「导入指定文件夹」重新导入。")
                .setNegativeButton("取消", null)
                .setPositiveButton("清除") { _, _ ->
                    App.db.clearImported()
                    refresh()
                }.show()
        }
        b.settingsRoot.addView(maint)

        val pref = section("播放偏好")
        val sw = Switch(requireContext()).apply {
            isChecked = App.db.getSetting("remember_pos", "1") == "1"
            text = "记住每首歌的播放进度"
            setTextColor(requireColor(R.color.text_main))
            setPadding(4, 12, 4, 12)
            setOnCheckedChangeListener { _, checked -> App.db.setSetting("remember_pos", if (checked) "1" else "0") }
        }
        pref.addView(sw)
        val fmSw = Switch(requireContext()).apply {
            isChecked = App.db.getSetting("fm_autoplay", "0") == "1"
            text = "打开 APP 自动续播上次 FM 频道"
            setTextColor(requireColor(R.color.text_main))
            setPadding(4, 12, 4, 12)
            setOnCheckedChangeListener { _, checked -> App.db.setSetting("fm_autoplay", if (checked) "1" else "0") }
        }
        pref.addView(fmSw)
        b.settingsRoot.addView(pref)

        buildOnlineSection()
        buildWebDavSection()

        val backup = section("备份与关于")
        row(backup, "导出曲库清单（JSON）", "仅含本地曲目标签与歌单，不含音频文件") { exportJson() }
        row(backup, "古四音乐 v1.0.6", getString(R.string.offline_notice))
        b.settingsRoot.addView(backup)
    }

    private fun buildOnlineSection() {
        val box = section("在线数据源（手机端内置 · 启动自动更新）")
        val builtinCount = com.gusi.music.local.online.OnlineRepository.enabledBuiltins(App.db).size
        val jsSources = com.gusi.music.local.online.OnlineRepository.enabledJsSources(App.db)
        val last = App.db.getSetting("source_last_result", "尚未更新")
        val lastAt = App.db.getSetting("source_last_update", "")
        val time = lastAt.toLongOrNull()?.let { java.text.SimpleDateFormat("MM-dd HH:mm", java.util.Locale.CHINA).format(it) } ?: "未执行"
        row(box, "立即更新数据源", "内置 $builtinCount 源 · 第三方 ${jsSources.size} 源 · 上次 $time：$last") {
            Ui.toast(requireContext(), "正在更新数据源…")
            thread {
                val r = com.gusi.music.local.online.SourceUpdater.update(App.db)
                requireActivity().runOnUiThread { Ui.toast(requireContext(), r.message); refresh() }
            }
        }
        row(box, "添加第三方 JS 音源（URL）", "支持洛雪 userApi 协议脚本，隐藏沙箱执行") {
            Ui.inputDialog(requireContext(), "粘贴音源脚本 URL", "https://.../latest.js") { url ->
                thread {
                    val resp = runCatching { com.gusi.music.local.online.Http.get(url.trim(), timeoutMs = 12000) }.getOrNull()
                    val script = resp?.body.orEmpty()
                    if (resp?.ok != true || script.length < 200 || !script.contains("lx")) {
                        requireActivity().runOnUiThread { Ui.toast(requireContext(), "脚本下载失败或格式不正确") }
                        return@thread
                    }
                    val meta = com.gusi.music.local.online.OnlineMerge.parseScriptMeta(script)
                    val id = "js:custom:" + url.trim().hashCode().toString(16)
                    App.db.saveOnlineSource(com.gusi.music.local.db.Database.OnlineSourceRow(
                        id, meta["name"] ?: "自定义音源", "js", meta["version"] ?: "", script, url.trim(),
                        true, "已导入", System.currentTimeMillis()))
                    requireActivity().runOnUiThread { Ui.toast(requireContext(), "已导入第三方音源"); refresh() }
                }
            }
        }
        jsSources.forEach { s ->
            row(box, "${s.name}（${s.version.ifBlank { "未标版本" }}）", "点击启停；长按删除") {
                App.db.setOnlineSourceEnabled(s.id, !s.enabled)
                refresh()
            }
            box.getChildAt(box.childCount - 1).setOnLongClickListener {
                AlertDialog.Builder(requireContext()).setTitle("删除「${s.name}」？")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("删除") { _, _ -> App.db.deleteOnlineSource(s.id); refresh() }.show()
                true
            }
        }
        com.gusi.music.local.online.SourceUpdater.seedBuiltins(App.db)
        b.settingsRoot.addView(box)
    }

    private fun buildWebDavSection() {
        val box = section("WebDAV 远程文件夹")
        val accounts = App.db.webDavAccounts()
        row(box, "添加 WebDAV 账号", "支持 NAS / AList / 网盘 WebDAV，远程刮削索引与播放") {
            webdavDialog(null) { a ->
                App.db.saveWebDavAccount(a)
                refresh()
            }
        }
        accounts.forEach { a ->
            val idx = App.db.webDavIndex(a.id).count { !it.isDir && com.gusi.music.local.webdav.WebDavClient.isAudio(it.name) }
            row(box, a.name, "${a.url} · 已索引 $idx 首 · 点击打开") {
                startActivity(Intent(requireContext(), WebDavActivity::class.java).putExtra("account_id", a.id))
            }
            box.getChildAt(box.childCount - 1).setOnLongClickListener {
                AlertDialog.Builder(requireContext()).setTitle("删除账号「${a.name}」？")
                    .setMessage("只删除本机索引与账号配置，不删除远程文件。")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("删除") { _, _ -> App.db.deleteWebDavAccount(a.id); refresh() }.show()
                true
            }
        }
        b.settingsRoot.addView(box)
    }

    private fun webdavDialog(existing: com.gusi.music.local.db.Database.WebDavAccount?, onSave: (com.gusi.music.local.db.Database.WebDavAccount) -> Unit) {
        val ctx = requireContext()
        val container = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(32, 16, 32, 8)
        }
        fun field(hint: String, value: String, inputType: Int = android.text.InputType.TYPE_CLASS_TEXT): android.widget.EditText =
            android.widget.EditText(ctx).apply {
                this.hint = hint; setText(value); this.inputType = inputType
                setTextColor(requireColor(R.color.text_main))
                setHintTextColor(requireColor(R.color.muted))
                container.addView(this)
            }
        val name = field("显示名称（如 群晖音乐）", existing?.name.orEmpty())
        val url = field("WebDAV 地址（https://host:port/dav）", existing?.url.orEmpty(), android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_URI)
        val user = field("用户名（匿名可留空）", existing?.username.orEmpty())
        val pass = field("密码", existing?.password.orEmpty(), android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD)
        AlertDialog.Builder(ctx).setTitle(if (existing == null) "添加 WebDAV 账号" else "编辑 WebDAV 账号")
            .setView(container)
            .setNegativeButton("取消", null)
            .setPositiveButton("保存") { _, _ ->
                if (url.text.toString().trim().isEmpty()) {
                    Ui.toast(ctx, "请填写 WebDAV 地址")
                    return@setPositiveButton
                }
                onSave(com.gusi.music.local.db.Database.WebDavAccount(
                    id = existing?.id ?: 0,
                    name = name.text.toString().trim().ifBlank { "WebDAV" },
                    url = url.text.toString().trim(),
                    username = user.text.toString().trim(),
                    password = pass.text.toString(),
                ))
            }.show()
    }

    private fun exportJson() {
        thread {
            try {
                val tracks = App.db.allTracks(true)
                val arr = JSONArray()
                tracks.forEach { t ->
                    arr.put(JSONObject().apply {
                        put("title", t.displayTitle); put("artist", t.displayArtist); put("album", t.displayAlbum)
                        put("duration_ms", t.durationMs); put("folder", t.folder); put("source", t.source)
                    })
                }
                val doc = JSONObject().apply { put("tracks", arr) }
                val dir = Scanner.usableExternalDir(requireContext())
                val out = File(dir, "gusi-music-library.json")
                out.writeText(doc.toString(2))
                activity?.runOnUiThread { Ui.toast(requireContext(), "已导出到 ${out.absolutePath}") }
            } catch (e: Exception) {
                activity?.runOnUiThread { Ui.toast(requireContext(), "导出失败：${e.message}") }
            }
        }
    }
}
