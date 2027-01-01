package com.gusi.music.local.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.View
import android.widget.ImageView
import android.widget.SeekBar
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.isVisible
import com.gusi.music.local.App
import com.gusi.music.local.CrashRecorder
import com.gusi.music.local.R
import com.gusi.music.local.databinding.ActivityMainBinding
import com.gusi.music.local.db.Database
import com.gusi.music.local.library.Downloader
import com.gusi.music.local.model.Track
import com.gusi.music.local.library.Importer
import com.gusi.music.local.library.Scanner
import com.gusi.music.local.online.OnlineCollection
import com.gusi.music.local.playback.PlaybackManager
import com.gusi.music.local.playback.PlaybackSnapshot
import com.gusi.music.local.util.CoverLoader
import kotlin.concurrent.thread

interface Refreshable {
    fun refresh()
}

class MainActivity : AppCompatActivity(), Refreshable {

    private data class NavItem(val id: Int, val tag: String, val iconId: Int, val labelId: Int)

    /** 底部导航仅 3 个一级入口；歌单 / 本地歌曲由首页快捷入口承载，设置由首页右上角进入。 */
    private val navItems = listOf(
        NavItem(R.id.nav_home, "home", R.id.nav_home_icon, R.id.nav_home_label),
        NavItem(R.id.nav_online, "online", R.id.nav_online_icon, R.id.nav_online_label),
        NavItem(R.id.nav_fm, "fm", R.id.nav_fm_icon, R.id.nav_fm_label),
    )

    private lateinit var b: ActivityMainBinding
    private var currentSnapshot = PlaybackSnapshot()
    private var applyingTab = false
    private var currentTab = "home"
    private var miniSeeking = false
    private var lastBackPressMs = 0L
    private val subTabStack = ArrayDeque<String>()
    private lateinit var backCallback: OnBackPressedCallback

    /** 系统文件夹选择器：只扫描用户所选文件夹，不做全机 MediaStore 扫描。 */
    private val importFolderLauncher = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { treeUri ->
        if (treeUri == null) return@registerForActivityResult
        runCatching {
            contentResolver.takePersistableUriPermission(treeUri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        Ui.toast(this, "正在扫描所选文件夹…")
        thread {
            val r = Importer.importFolder(this, App.db, treeUri)
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                Ui.toast(this, "已从所选文件夹导入 ${r.audioCount} 首歌曲、${r.lyricsCount} 份歌词")
                refreshAll()
            }
        }
    }

    private val permLauncher = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        if (result[Manifest.permission.POST_NOTIFICATIONS] == false) {
            Ui.toast(this, "未授予通知权限，后台播放仍可使用，但通知栏不显示控制条")
        }
    }

    private val stateListener: (PlaybackSnapshot) -> Unit = { s -> runOnUiThread {
        if (!isDestroyed && !isFinishing) renderMini(s)
    } }

    override fun onCreate(savedInstanceState: Bundle?) {
        Skin.apply(this)
        super.onCreate(savedInstanceState)
        b = ActivityMainBinding.inflate(layoutInflater)
        setContentView(b.root)
        // 底部手势区交由导航栏承载，保证底栏背景连续到屏幕底边且内容不被遮挡
        Fullscreen.apply(this, b.bottomNav)

        // 系统返回手势（含右滑）由 OnBackPressedDispatcher 分发：
        // 在线结果态先退回原分类；二级页（歌单 / 全部歌曲 / 设置）按进入层级逐级返回；
        // 只有回到一级页（首页 / 在线音乐 / FM）才进入「连续两次返回退出」判断。
        backCallback = object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val online = supportFragmentManager.findFragmentByTag("online") as? OnlineFragment
                if (currentTab == "online" && online != null && online.handleBack()) return
                if (subTabStack.isNotEmpty()) {
                    lastBackPressMs = 0L
                    val prev = subTabStack.removeLast()
                    showTab(prev, syncNav = isRootTab(prev), recordHistory = false)
                    return
                }
                val now = SystemClock.elapsedRealtime()
                if (App.db.getSetting("double_back_exit", "1") == "1" &&
                    now - lastBackPressMs >= 2000L
                ) {
                    lastBackPressMs = now
                    Ui.toast(this@MainActivity, "再按一次返回退出")
                    return
                }
                lastBackPressMs = 0L
                isEnabled = false
                onBackPressedDispatcher.onBackPressed()
            }
        }
        onBackPressedDispatcher.addCallback(this, backCallback)

        navItems.forEach { item ->
            val navView = b.bottomNav.findViewById<View>(item.id)
            Motion.pressable(navView)
            navView.setOnClickListener { showTab(item.tag) }
        }
        savedInstanceState?.getStringArrayList("sub_tab_stack")?.let { subTabStack.addAll(it) }
        showTab(savedInstanceState?.getString("tab") ?: "home", recordHistory = false)

        Motion.pressable(b.miniPlayer.miniPlay)
        Motion.pressable(b.miniPlayer.miniNext)
        b.miniPlayer.root.setOnClickListener { startActivity(Intent(this, PlayerActivity::class.java)) }
        b.miniPlayer.miniProgress.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(seekBar: SeekBar?, progress: Int, fromUser: Boolean) = Unit
            override fun onStartTrackingTouch(seekBar: SeekBar?) { miniSeeking = true }
            override fun onStopTrackingTouch(seekBar: SeekBar?) {
                miniSeeking = false
                val duration = currentSnapshot.durationMs
                if (seekBar != null && duration > 0) {
                    PlaybackManager.seekTo(seekBar.progress.toLong() * duration / 1000L)
                }
            }
        })
        b.miniPlayer.miniPlay.setOnClickListener { PlaybackManager.playPause() }
        b.miniPlayer.miniNext.setOnClickListener { PlaybackManager.next() }
        b.miniPlayer.miniMore.setOnClickListener { showMiniMore() }
        b.miniPlayer.miniFav.setOnClickListener {
            if (currentSnapshot.hasTrack) {
                val added = App.db.toggleFavorite(currentSnapshot.trackId)
                Ui.toast(this, if (added) "已加入我喜欢" else "已取消喜欢")
                renderMini(currentSnapshot)
                refreshAll()
            }
        }
        PlaybackManager.addListener(stateListener)

        requestPermissionsIfNeeded()
        maybePromptFirstLogin()
        CrashRecorder.read(this)?.let { report ->
            CrashRecorder.clear(this)
            androidx.appcompat.app.AlertDialog.Builder(this)
                .setTitle("上次运行异常堆栈")
                .setMessage(report)
                .setPositiveButton("复制堆栈") { _, _ ->
                    val cm = getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                    cm.setPrimaryClip(android.content.ClipData.newPlainText("gusi_crash", report))
                    Ui.toast(this, "已复制，可粘贴发送以定位闪退")
                }
                .setNegativeButton("关闭", null)
                .show()
        }
        if (App.db.getSetting("fm_autoplay", "0") == "1") {
            // 配置重建后可能已由 showTab("fm") 恢复了该 Fragment，不得重复 add 同 tag；
            // postDelayed 绑定当前窗口，销毁后不再持有旧 Fragment 引用或操作已结束的 Activity。
            if (supportFragmentManager.findFragmentByTag("fm") == null) {
                val fm = FmFragment()
                supportFragmentManager.beginTransaction().add(R.id.container, fm, "fm").hide(fm).commitAllowingStateLoss()
            }
            b.miniPlayer.root.postDelayed({
                if (isDestroyed || isFinishing) return@postDelayed
                (supportFragmentManager.findFragmentByTag("fm") as? FmFragment)?.autoplayLast()
            }, 1200L)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString("tab", currentTab)
        outState.putStringArrayList("sub_tab_stack", ArrayList(subTabStack))
    }

    override fun onResume() {
        super.onResume()
        // 从播放页/曲目菜单下载完成后返回时同步本地曲库（全部歌曲、文件夹、曲库统计）
        refreshAll()
    }

    override fun onDestroy() {
        PlaybackManager.removeListener(stateListener)
        super.onDestroy()
    }

    /** 首次打开且尚无账号时弹出登录提醒；用户选择后写入标记，不再重复打扰。 */
    private fun maybePromptFirstLogin() {
        if (App.db.activeAccount() != null) {
            App.db.setSetting("first_login_prompt_done", "1")
            return
        }
        if (App.db.getSetting("first_login_prompt_done", "0") == "1") return
        val view = layoutInflater.inflate(R.layout.dialog_first_login, null)
        val dialog = androidx.appcompat.app.AlertDialog.Builder(this)
            .setView(view)
            .setCancelable(false)
            .create()
        dialog.window?.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(android.graphics.Color.TRANSPARENT))
        view.findViewById<View>(R.id.first_login_go).setOnClickListener {
            App.db.setSetting("first_login_prompt_done", "1")
            dialog.dismiss()
            startActivity(Intent(this, QuickLoginActivity::class.java))
        }
        view.findViewById<View>(R.id.first_login_skip).setOnClickListener {
            App.db.setSetting("first_login_prompt_done", "1")
            dialog.dismiss()
        }
        dialog.show()
    }

    private fun requestPermissionsIfNeeded() {
        val need = ArrayList<String>()
        if (!Scanner.hasAudioPermission(this)) need.add(Scanner.audioPermission())
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) need.add(Manifest.permission.POST_NOTIFICATIONS)
        if (need.isNotEmpty()) permLauncher.launch(need.toTypedArray())
    }

    fun openImport() {
        importFolderLauncher.launch(null)
    }

    fun rescan() {
        thread {
            val r = Scanner.scan(this, App.db)
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                if (r.inserted > 0 || r.updated > 0) {
                    Ui.toast(this, "扫描完成：新增 ${r.inserted} 首，更新 ${r.updated} 首")
                }
                refreshAll()
            }
        }
    }

    override fun refresh() = refreshAll()

    fun refreshAll() {
        supportFragmentManager.fragments.forEach { (it as? Refreshable)?.refresh() }
    }

    private fun selectNav(id: Int) {
        navItems.forEach { item ->
            val active = item.id == id
            val view = b.bottomNav.findViewById<View>(item.id)
            view.isSelected = active
            val color = Skin.resolve(this, if (active) R.color.accent else R.color.muted)
            b.bottomNav.findViewById<ImageView>(item.iconId).setColorFilter(color)
            b.bottomNav.findViewById<TextView>(item.labelId).setTextColor(color)
        }
    }

    private fun isRootTab(tag: String): Boolean = navItems.any { it.tag == tag }

    fun showTab(tag: String, syncNav: Boolean = true, recordHistory: Boolean = true) {
        if (applyingTab) return
        if (tag != currentTab && recordHistory) {
            // 底栏一级页是新的导航根，清空二级页栈；进入二级页时记录来源层级供返回键逐级回退。
            if (isRootTab(tag)) subTabStack.clear() else subTabStack.addLast(currentTab)
        }
        applyingTab = true
        try {
            val existing = supportFragmentManager.findFragmentByTag(tag)
            val frag = existing ?: when (tag) {
                "songs" -> SongsFragment()
                "playlists" -> PlaylistsFragment()
                "online" -> OnlineFragment()
                "fm" -> FmFragment()
                "settings" -> SettingsFragment()
                else -> HomeFragment()
            }
            val tx = supportFragmentManager.beginTransaction()
            supportFragmentManager.fragments.forEach { tx.hide(it) }
            if (existing == null) tx.add(R.id.container, frag, tag) else tx.show(frag)
            tx.commitAllowingStateLoss()
            supportFragmentManager.executePendingTransactions()
            if (tag != currentTab) frag.view?.let { Motion.pageEnter(it) }
            currentTab = tag
            if (syncNav) selectNav(navItems.firstOrNull { it.tag == tag }?.id ?: -1)
            if (::backCallback.isInitialized) backCallback.isEnabled = true
            (frag as? Refreshable)?.refresh()
        } finally {
            applyingTab = false
        }
    }

    /** 首页快捷入口直达音乐库三类分区之一。 */
    fun openLibrary(section: String) {
        showTab("playlists")
        (supportFragmentManager.findFragmentByTag("playlists") as? PlaylistsFragment)?.selectSection(section)
    }

    /** 从「音乐库 → 我喜欢的歌单」直达在线音乐对应歌单详情。 */
    fun openOnlineCollection(c: OnlineCollection) {
        showTab("online")
        (supportFragmentManager.findFragmentByTag("online") as? OnlineFragment)?.openCollection(c)
    }

    /** 第十九轮迷你更多菜单：与网页同框架，每项真功能（无一起听假项）。 */
    private fun showMiniMore() {
        val s = currentSnapshot
        if (!s.hasTrack) return
        val disliked = App.db.preferenceOf(s.trackId) == Database.PREF_DISLIKE
        val items = arrayOf("播放队列", "播放模式：" + s.mode.label + "（点击切换）", "下载到本地（本机设备）", "分享", "音效", if (disliked) "取消减少推荐" else "减少推荐")
        androidx.appcompat.app.AlertDialog.Builder(this)
            .setTitle(s.title)
            .setItems(items) { _, which ->
                when (which) {
                    0 -> startActivity(Intent(this, PlayerActivity::class.java).putExtra("open_queue", true))
                    1 -> {
                        val next = s.mode.next()
                        PlaybackManager.setMode(next)
                        Ui.toast(this, next.label)
                    }
                    2 -> {
                        val track = App.db.getTrack(s.trackId)
                        if (track == null || track.source != Track.SOURCE_ONLINE) {
                            Ui.toast(this, "该曲目已在本地曲库中")
                        } else {
                            Ui.toast(this, "正在下载「${track.displayTitle}」…")
                            Downloader.downloadAsync(this, track.id, onProgress = {}) { r ->
                                if (!isDestroyed && !isFinishing) {
                                    Ui.toast(this, if (r == null) "下载失败，请检查网络或数据源"
                                        else if (r.alreadyExists) "已下载过：${r.file.name}"
                                        else "已下载到「${Downloader.DOWNLOAD_FOLDER}」：${r.file.name}")
                                }
                            }
                        }
                    }
                    3 -> {
                        val send = Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(Intent.EXTRA_SUBJECT, s.title)
                            putExtra(Intent.EXTRA_TEXT, "正在听《${s.title}》— ${s.artist}（古四音乐）")
                        }
                        startActivity(Intent.createChooser(send, "分享当前曲目"))
                    }
                    4 -> startActivity(Intent(this, AudioFxActivity::class.java))
                    5 -> {
                        App.db.setPreference(s.trackId, if (disliked) Database.PREF_NONE else Database.PREF_DISLIKE)
                        Ui.toast(this, if (disliked) "已取消减少推荐" else "已减少推荐，将显著减少推送这首歌")
                        renderMini(currentSnapshot)
                    }
                }
            }.show()
    }

    private fun renderMini(s: PlaybackSnapshot) {
        currentSnapshot = s
        b.miniPlayer.root.isVisible = s.hasTrack
        if (!s.hasTrack) return
        b.miniPlayer.miniTitle.text = s.title
        b.miniPlayer.miniDur.text = Ui.time(s.durationMs) // 第二十六轮迷你总时长常显
        b.miniPlayer.miniArtist.text = s.artist
        if (!miniSeeking) {
            b.miniPlayer.miniProgress.progress = if (s.durationMs > 0) {
                (s.positionMs * 1000 / s.durationMs).toInt().coerceIn(0, 1000)
            } else 0
        }
        b.miniPlayer.miniPlay.setImageResource(if (s.playing) R.drawable.ic_notif_pause else R.drawable.ic_notif_play)
        val favorited = App.db.isFavorite(s.trackId)
        b.miniPlayer.miniFav.setImageResource(if (favorited) R.drawable.ic_favorite_on else R.drawable.ic_favorite_off)
        b.miniPlayer.miniFav.imageTintList = android.content.res.ColorStateList.valueOf(
            Skin.resolve(this, if (favorited) R.color.accent else R.color.text_main)
        )
        App.db.getTrack(s.trackId)?.let { CoverLoader.bind(b.miniPlayer.miniCover, it) }
    }
}
