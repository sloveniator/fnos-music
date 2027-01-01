package com.gusi.music.local.ui

import android.animation.ObjectAnimator
import android.app.Dialog
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Bundle
import android.view.GestureDetector
import android.view.Gravity
import android.view.MotionEvent
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.view.animation.LinearInterpolator
import android.widget.SeekBar
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.databinding.ActivityPlayerBinding
import com.gusi.music.local.db.Database
import com.gusi.music.local.library.Downloader
import com.gusi.music.local.library.LyricParser
import com.gusi.music.local.model.LyricLine
import com.gusi.music.local.model.PlayMode
import com.gusi.music.local.model.Track
import com.gusi.music.local.playback.PlaybackManager
import com.gusi.music.local.playback.PlaybackSnapshot
import com.gusi.music.local.util.CoverLoader
import java.io.File

class PlayerActivity : AppCompatActivity() {

    private lateinit var b: ActivityPlayerBinding
    private var lyrics = emptyList<LyricLine>()
    private var lyricIndex = -1
    private var lyricPositionMs = 0L // 第十一轮逐字刷色用的当前播放位置
    private var currentTrackId = -1L
    private var seeking = false
    private var showLyrics = true
    private var vinylAnimator: ObjectAnimator? = null

    private val lyricAdapter = object : RecyclerView.Adapter<LyricVH>() {
        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): LyricVH =
            LyricVH(LayoutInflater.from(parent.context).inflate(R.layout.item_lyric, parent, false))

        override fun onBindViewHolder(holder: LyricVH, position: Int) {
            val active = position == lyricIndex
            val line = lyrics[position]
            // 第十一轮逐字刷色：当前行有可信逐字数据时按字着色（已唱 accent→accent2
            // 渐变、正在唱 accent2、未唱 muted）；无逐字退回整行高亮，不报错。
            if (active && line.words.isNotEmpty()) {
                val ctx = holder.text.context
                val sung = Skin.resolve(ctx, R.color.accent)
                val cur = Skin.resolve(ctx, R.color.accent2)
                val dim = Skin.resolve(ctx, R.color.muted)
                val span = android.text.SpannableString(line.text)
                line.words.forEachIndexed { wi, w ->
                    val nextStart = line.words.getOrNull(wi + 1)?.startMs ?: (w.endMs + 400)
                    val end = if (w.endMs > w.startMs) w.endMs else nextStart
                    val color = when {
                        lyricPositionMs >= end -> sung
                        lyricPositionMs >= w.startMs -> cur
                        else -> dim
                    }
                    val from = w.offset.coerceIn(0, line.text.length)
                    val to = (w.offset + w.length).coerceIn(from, line.text.length)
                    if (to > from) span.setSpan(
                        android.text.style.ForegroundColorSpan(color), from, to,
                        android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE,
                    )
                }
                holder.text.text = span
            } else {
                holder.text.text = line.text
            }
            holder.text.setTextColor(Skin.resolve(holder.text.context, if (active) R.color.accent else R.color.muted))
            holder.text.textSize = holder.text.resources.getDimension(
                if (active) R.dimen.text_title else R.dimen.text_body
            ) / holder.text.resources.displayMetrics.scaledDensity
        }

        override fun getItemCount(): Int = lyrics.size
    }

    class LyricVH(val view: View) : RecyclerView.ViewHolder(view) {
        val text: TextView = view.findViewById(R.id.lyric_text)
    }

    private val listener: (PlaybackSnapshot) -> Unit = { s -> runOnUiThread { render(s) } }
    private var liquid: LiquidGradientDrawable? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        Skin.apply(this)
        super.onCreate(savedInstanceState)
        Fullscreen.apply(this)
        b = ActivityPlayerBinding.inflate(layoutInflater)
        setContentView(b.root)
        liquid = LiquidBackdrop.apply(this, b.root)
        b.playerPlay.setOnClickListener { PlaybackManager.playPause(); Motion.springTap(b.playerPlay) }
        // v1.0.47 统一控制面板瘦身：全部控件按压即时缩放+弹簧回弹（Emil/Motion，不消费事件）
        listOf(b.playerMode, b.playerShuffle, b.playerPrev, b.playerNext, b.playerFav, b.playerDislike,
            b.playerVolume, b.playerBack, b.playerMore)
            .forEach { Motion.pressable(it) }
        // 第七轮顶栏真平衡：左返回 / 中眉题 / 右下载管理（歌词、队列已移入底部 7 槽）
        b.playerBack.setOnClickListener { finish() }
        // 7 槽等宽镜像：槽框（weight=1 × 56dp）为触控区，点击转发给槽内圆钮，
        // 窄屏单槽宽不足 48dp 时仍有整槽命中；无障碍仍聚焦圆钮本身（槽框 importantForAccessibility=no）
        for (i in 0 until b.playerTransportRow.childCount) {
            val slot = b.playerTransportRow.getChildAt(i) as? ViewGroup ?: continue
            slot.setOnClickListener { slot.getChildAt(0)?.performClick() }
        }
        b.playerPrev.setOnClickListener { PlaybackManager.prev() }
        b.playerNext.setOnClickListener { PlaybackManager.next() }
        // 第九轮 openspot 框架：随机开关与循环三态拆分（控制行两端镜像）
        b.playerShuffle.setOnClickListener {
            val s = PlaybackManager.snapshot()
            val next = if (s.mode == PlayMode.SHUFFLE) PlayMode.LOOP_ALL else PlayMode.SHUFFLE
            PlaybackManager.setMode(next)
            Motion.springTap(b.playerShuffle)
            Ui.toast(this, if (next == PlayMode.SHUFFLE) "随机播放：开" else "随机播放：关")
        }
        b.playerMode.setOnClickListener {
            val s = PlaybackManager.snapshot()
            val next = when (s.mode) {
                PlayMode.SEQUENTIAL -> PlayMode.LOOP_ALL
                PlayMode.LOOP_ALL -> PlayMode.LOOP_ONE
                else -> PlayMode.SEQUENTIAL
            }
            PlaybackManager.setMode(next)
            Motion.springTap(b.playerMode)
            Ui.toast(this, next.label)
        }
        // 第二十二轮 ···折叠：队列/加入歌单/下载/分享/下载管理全进更多菜单
        b.playerMore.setOnClickListener { showPlayerMore() }
        if (intent?.getBooleanExtra("open_queue", false) == true) b.root.post { showQueue() }
        b.playerFav.setOnClickListener {
            val s = PlaybackManager.snapshot()
            if (s.hasTrack) {
                val liked = App.db.preferenceOf(s.trackId) == Database.PREF_LIKE
                App.db.setPreference(s.trackId, if (liked) Database.PREF_NONE else Database.PREF_LIKE)
                PlaybackManager.refreshPersonalization()
                Ui.toast(this, if (liked) "已取消喜欢" else "已喜欢，将更常推荐这首歌")
                Motion.springTap(b.playerFav)
                render(s)
            } else Ui.toast(this, "暂无可评价的曲目")
        }
        b.playerDislike.setOnClickListener {
            val s = PlaybackManager.snapshot()
            if (s.hasTrack) {
                val disliked = App.db.preferenceOf(s.trackId) == Database.PREF_DISLIKE
                App.db.setPreference(s.trackId, if (disliked) Database.PREF_NONE else Database.PREF_DISLIKE)
                PlaybackManager.refreshPersonalization()
                Ui.toast(this, if (disliked) "已取消不喜欢" else "已不喜欢，将显著减少推送这首歌")
                Motion.springTap(b.playerDislike)
                render(s)
            } else Ui.toast(this, "暂无可评价的曲目")
        }
        // v1.0.50 喜欢/不喜欢两个独立圆形钮（喜欢左、不喜欢右）：紧贴专辑下方，显隐按形态规则
        // v1.0.49 音效移入设置页「播放与交互」；第七轮歌词切换钮移入底部 7 槽第 2 槽（与下载镜像）
        // v1.0.50 默认值按形态：竖屏默认显示专辑+双钮，横屏默认显示歌词列；
        // 已手动切换过的持久化状态优先，旋转/形态变化时 applyLyricsMode 按新形态重算显隐。
        val storedLyrics = App.db.getSetting("player_show_lyrics", "")
        showLyrics = if (storedLyrics.isEmpty()) !isPortraitForm() else storedLyrics == "1"
        // 第十轮交互代按钮：歌词钮删除，点封面组合切换（竖屏=全屏歌词/返回封面，
        // 横屏=歌词列显隐）；喜欢/不喜欢双钮自带点击不触发。按压反馈挂封套/唱片。
        Motion.pressable(b.playerSleeve)
        Motion.pressable(b.playerDisc)
        b.playerCoverWrap.setOnClickListener { toggleLyrics() }
        // 竖屏歌词态点歌词区返回封面：单 tap 判定不拦截滚动（歌词行无 seek 点击）
        val lyricTap = GestureDetector(this, object : GestureDetector.SimpleOnGestureListener() {
            override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
                if (isPortraitForm() && showLyrics) toggleLyrics()
                return false
            }
        })
        b.playerLyrics.addOnItemTouchListener(object : RecyclerView.SimpleOnItemTouchListener() {
            override fun onInterceptTouchEvent(rv: RecyclerView, e: MotionEvent): Boolean {
                lyricTap.onTouchEvent(e)
                return false
            }
        })
        b.playerLyricsEmpty.setOnClickListener { if (showLyrics) toggleLyrics() }
        // 首次进入一次性轻提示，之后不再打扰
        if (App.db.getSetting("cover_hint_done", "").isEmpty()) {
            App.db.setSetting("cover_hint_done", "1")
            Ui.toast(this, "点封面看歌词")
        }
        // 第十轮底部行音量最左：调系统媒体音量面板（真生效，与网页音量浮层同位）
        b.playerVolume.setOnClickListener {
            val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
            am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_SAME, AudioManager.FLAG_SHOW_UI)
        }
        applyLyricsMode(animate = false)
        b.playerSeek.setOnSeekBarChangeListener(object : android.widget.SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(seekBar: android.widget.SeekBar?, progress: Int, fromUser: Boolean) {
                if (fromUser) b.playerCur.text = Ui.time(progress.toLong())
            }
            override fun onStartTrackingTouch(seekBar: android.widget.SeekBar?) {
                seeking = true
                // v1.0.48：时长平时隐藏，拖动时两端浮现当前/全曲，松手淡出
                listOf(b.playerCur, b.playerDur).forEach {
                    it.animate().cancel(); it.animate().alpha(1f).setDuration(Motion.PRESS_MS).start()
                }
                // 拖动时进度轴纵向放大高亮（与网页波形播放头放大同一语言）
                if (Motion.enabled(this@PlayerActivity)) {
                    b.playerSeek.animate().cancel()
                    b.playerSeek.animate().scaleY(1.3f)
                        .setInterpolator(Motion.easeOut).setDuration(Motion.PRESS_MS).start()
                }
            }
            override fun onStopTrackingTouch(seekBar: android.widget.SeekBar?) {
                seeking = false
                listOf(b.playerCur, b.playerDur).forEach {
                    it.animate().cancel(); it.animate().alpha(0f).setDuration(Motion.PRESS_MS).start()
                }
                if (Motion.enabled(this@PlayerActivity)) {
                    b.playerSeek.animate().cancel()
                    b.playerSeek.animate().scaleY(1f)
                        .setInterpolator(Motion.springScale).setDuration(Motion.POP_MS).start()
                } else b.playerSeek.scaleY = 1f
                seekBar?.let { PlaybackManager.seekTo(it.progress.toLong()) }
            }
        })
        b.playerLyrics.layoutManager = LinearLayoutManager(this)
        b.playerLyrics.adapter = lyricAdapter
        // 圆形黑胶封面：沿用 XML 的 bg_cover_circle + outlineProvider="background"，
        // 不在旋转/尺寸变化时重算自定义 outline；硬件图层缓存旋转纹理，避免闪烁。
        b.playerDisc.setLayerType(View.LAYER_TYPE_HARDWARE, null)
        vinylAnimator = ObjectAnimator.ofFloat(b.playerDisc, View.ROTATION, 0f, 360f).apply {
            duration = 20_000L
            repeatCount = ObjectAnimator.INFINITE
            interpolator = LinearInterpolator()
        }
        // 入场：唱片 → 左上角曲名行 → 进度行 → 传输行依次上滑淡入 stagger（30-60ms 递减间隔）
        Motion.staggerEnter(listOf(b.playerSleeve, b.playerDisc, b.playerPrefDuo, b.playerTrackRow, b.playerSeekRow, b.playerTransportRow))
        PlaybackManager.addListener(listener)
    }

    override fun onResume() {
        super.onResume()
        liquid?.start()
        // 从其他页面收藏/评价/切换账号后返回时，刷新偏好权重并按数据库真实状态重绘。
        PlaybackManager.refreshPersonalization()
        render(PlaybackManager.snapshot())
    }

    override fun onPause() {
        liquid?.stop()
        super.onPause()
    }

    override fun onDestroy() {
        PlaybackManager.removeListener(listener)
        vinylAnimator?.cancel()
        liquid?.stop()
        super.onDestroy()
    }

    /** 竖屏形态（规则2）；横屏含手机小横屏/平板/车机（规则3）。 */
    private fun isPortraitForm(): Boolean =
        resources.configuration.orientation ==
            android.content.res.Configuration.ORIENTATION_PORTRAIT

    /**
     * v1.0.50 歌词/专辑形态规则（取代 v1.0.49 显隐规则）：
     * - 竖屏（规则2）：默认专辑+喜欢/不喜欢同步显示；显示歌词时专辑组消失、
     *   歌词占满舞台全屏阅读，二选一交叉淡入。
     * - 横屏（规则3，平板/车机大横屏 sw≥600dp 与手机小横屏同归此类：
     *   横屏宽度足够双栏，歌词不挤占专辑；sw600 仅由 values 限定符放大尺寸）：
     *   专辑+双钮常显于左栏，歌词钮只管右栏歌词显隐（INVISIBLE 保布局不跳）。
     * 双钮紧贴专辑组合下方 20dp 与专辑成组，距底部面板明显拉开。
     * 交叉淡入 <300ms，系统关动画（Motion.enabled=false）时直接切换；
     * 状态持久化 player_show_lyrics，默认值按形态（竖屏专辑、横屏歌词）。
     */
    private fun toggleLyrics() {
        showLyrics = !showLyrics
        App.db.setSetting("player_show_lyrics", if (showLyrics) "1" else "0")
        applyLyricsMode(animate = true)
    }

    private fun applyLyricsMode(animate: Boolean) {
        val show = showLyrics
        val portrait = isPortraitForm()
        // 歌词钮已删：无障碍描述挂封面组合（竖屏二选一 / 横屏歌词列显隐）
        b.playerCoverWrap.contentDescription =
            if (portrait) (if (show) "点歌词区返回封面" else "点封面看歌词")
            else (if (show) "点封面隐藏歌词" else "点封面显示歌词")
        val lyricsWrap = b.playerLyricsWrap
        val coverWrap = b.playerCoverWrap
        // 双钮在专辑组内，竖屏随专辑组显隐，横屏常显
        b.playerPrefDuo.visibility = View.VISIBLE
        if (!portrait) {
            coverWrap.visibility = View.VISIBLE
            coverWrap.alpha = 1f
            if (!animate || !Motion.enabled(this)) {
                lyricsWrap.visibility = if (show) View.VISIBLE else View.INVISIBLE
                lyricsWrap.alpha = 1f
                return
            }
            if (show) {
                lyricsWrap.visibility = View.VISIBLE
                lyricsWrap.alpha = 0f
                lyricsWrap.animate().cancel()
                lyricsWrap.animate().alpha(1f)
                    .setInterpolator(Motion.easeOut).setDuration(240L).start()
            } else {
                lyricsWrap.animate().cancel()
                lyricsWrap.animate().alpha(0f).setDuration(Motion.PRESS_MS)
                    .withEndAction {
                        lyricsWrap.visibility = View.INVISIBLE; lyricsWrap.alpha = 1f
                    }.start()
            }
            return
        }
        if (!animate || !Motion.enabled(this)) {
            lyricsWrap.visibility = if (show) View.VISIBLE else View.GONE
            coverWrap.visibility = if (show) View.GONE else View.VISIBLE
            lyricsWrap.alpha = 1f; coverWrap.alpha = 1f
            return
        }
        val fadeIn: View = if (show) lyricsWrap else coverWrap
        val fadeOut: View = if (show) coverWrap else lyricsWrap
        fadeOut.animate().cancel()
        fadeOut.animate().alpha(0f).setDuration(Motion.PRESS_MS)
            .withEndAction { fadeOut.visibility = View.GONE; fadeOut.alpha = 1f }.start()
        fadeIn.visibility = View.VISIBLE
        fadeIn.alpha = 0f
        fadeIn.translationY = 12f
        fadeIn.animate().cancel()
        fadeIn.animate().alpha(1f).translationY(0f)
            .setInterpolator(Motion.easeOut).setDuration(240L).start()
    }

    private fun render(s: PlaybackSnapshot) {
        b.playerTitle.text = s.title.ifBlank { "未选择曲目" }
        val kind = when (s.source) {
            com.gusi.music.local.model.Track.SOURCE_ONLINE -> "在线"
            com.gusi.music.local.model.Track.SOURCE_WEBDAV -> "WebDAV"
            else -> ""
        }
        val rateTag = if (s.rate in 0.1f..3f && s.rate != 1f) " · ${s.rate}x" else ""
        // 第七轮左上角三行：曲名 / 歌手 / 专辑小字（来源与倍速并入专辑行，空行不占位）
        b.playerSub.text = s.artist
        b.playerSub.visibility = if (s.artist.isBlank()) View.GONE else View.VISIBLE
        b.playerAlbum.text = listOf(s.album, kind.ifBlank { null }, rateTag.ifBlank { null })
            .filter { !it.isNullOrBlank() }.joinToString(" · ")
        b.playerAlbum.visibility = if (b.playerAlbum.text.isBlank()) View.GONE else View.VISIBLE
        b.playerPlay.setImageResource(if (s.playing) R.drawable.ic_notif_pause else R.drawable.ic_notif_play)
        if (s.playing && App.db.getSetting("rotating_cover", "1") == "1") {
            if (vinylAnimator?.isPaused == true) vinylAnimator?.resume()
            else if (vinylAnimator?.isStarted != true) vinylAnimator?.start()
        } else {
            vinylAnimator?.pause()
        }
        val pref = if (s.hasTrack) App.db.preferenceOf(s.trackId) else Database.PREF_NONE
        val favorited = pref == Database.PREF_LIKE
        val disliked = pref == Database.PREF_DISLIKE
        b.playerFav.setImageResource(if (favorited) R.drawable.ic_favorite_on else R.drawable.ic_favorite_off)
        b.playerFav.imageTintList = android.content.res.ColorStateList.valueOf(
            Skin.resolve(this, if (favorited) R.color.accent else R.color.text_main)
        )
        b.playerDislike.setImageResource(if (disliked) R.drawable.ic_heart_slash_on else R.drawable.ic_heart_slash_off)
        b.playerDislike.imageTintList = android.content.res.ColorStateList.valueOf(
            Skin.resolve(this, if (disliked) R.color.danger else R.color.text_main)
        )
        b.playerDislike.contentDescription = if (disliked) "取消不喜欢" else "不喜欢"
        b.playerFav.contentDescription = if (favorited) "取消喜欢" else "喜欢"
        // 选中态不只靠图标颜色：独立圆钮底色+描边同步切换
        if (favorited) b.playerFav.setBackgroundResource(R.drawable.bg_pref_fab_on_love)
        else b.playerFav.setBackgroundResource(R.drawable.bg_pref_fab)
        if (disliked) b.playerDislike.setBackgroundResource(R.drawable.bg_pref_fab_on_dislike)
        else b.playerDislike.setBackgroundResource(R.drawable.bg_pref_fab)
        b.playerMode.setImageResource(
            when (s.mode) {
                PlayMode.LOOP_ONE -> R.drawable.ic_mode_loop_one
                else -> R.drawable.ic_mode_loop_all
            }
        )
        b.playerMode.imageTintList = android.content.res.ColorStateList.valueOf(
            Skin.resolve(this, if (s.mode == PlayMode.LOOP_ALL || s.mode == PlayMode.LOOP_ONE) R.color.accent else R.color.muted)
        )
        b.playerShuffle.imageTintList = android.content.res.ColorStateList.valueOf(
            Skin.resolve(this, if (s.mode == PlayMode.SHUFFLE) R.color.accent else R.color.text_main)
        )
        b.playerCur.text = Ui.time(s.positionMs)
        b.playerDur.text = Ui.time(s.durationMs)
        if (!seeking) b.playerSeek.max = s.durationMs.toInt().coerceAtLeast(1)
        if (!seeking) b.playerSeek.progress = s.positionMs.toInt().coerceIn(0, b.playerSeek.max)
        if (s.hasTrack) {
            // v1.0.48 双封面同图：方形封套（圆角方形）+ 唱片中心封面标（圆形）
            val coverPx = resources.getDimensionPixelSize(R.dimen.player_sleeve).coerceIn(160, 960)
            App.db.getTrack(s.trackId)?.let {
                CoverLoader.bindSquare(b.playerSleeve, it, coverPx)
                CoverLoader.bind(b.playerDisc, it, coverPx)
            }
        }
        if (s.trackId != currentTrackId) {
            currentTrackId = s.trackId
            loadLyrics(s)
        }
        lyricPositionMs = s.positionMs
        val idx = LyricParser.indexAt(lyrics, s.positionMs)
        if (idx == lyricIndex && idx >= 0 && lyrics.getOrNull(idx)?.words?.isNotEmpty() == true) {
            lyricAdapter.notifyItemChanged(idx) // 同行内推进逐字刷色，只刷新当前行
        }
        if (idx != lyricIndex) {
            lyricIndex = idx
            lyricAdapter.notifyDataSetChanged()
            if (idx >= 0) {
                val offset = resources.getDimensionPixelSize(R.dimen.player_padding) * 2
                (b.playerLyrics.layoutManager as LinearLayoutManager).scrollToPositionWithOffset(idx, offset)
            }
        }
    }

    private fun loadLyrics(s: PlaybackSnapshot) {
        var text = s.lyricText
        val path = s.lyricsPath ?: if (s.uri.startsWith("file://")) {
            val f = File(s.uri.removePrefix("file://"))
            File(f.parentFile ?: return, f.nameWithoutExtension + ".lrc").absolutePath
        } else null
        if (text.isBlank() && path != null) {
            runCatching {
                val uri = Uri.parse(path)
                text = when (uri.scheme) {
                    "content" -> contentResolver.openInputStream(uri)?.use { it.reader(Charsets.UTF_8).readText() }.orEmpty()
                    "http", "https" -> {
                        val headers = HashMap<String, String>()
                        App.db.getTrack(s.trackId)?.headers?.let { raw ->
                            val arr = org.json.JSONArray(raw)
                            for (i in 0 until arr.length()) {
                                val pair = arr.optJSONArray(i) ?: continue
                                if (pair.length() >= 2) headers[pair.optString(0)] = pair.optString(1)
                            }
                        }
                        com.gusi.music.local.online.Http.get(path, headers, timeoutMs = 8000).body
                    }
                    else -> File(path).readText(Charsets.UTF_8)
                }
            }
        }
        lyrics = LyricParser.parse(text)
        lyricIndex = -1
        b.playerLyrics.visibility = if (lyrics.isEmpty()) View.GONE else View.VISIBLE
        b.playerLyricsEmpty.visibility = if (lyrics.isEmpty()) View.VISIBLE else View.GONE
        lyricAdapter.notifyDataSetChanged()
    }

    private fun showPlayerMore() {
        val items = arrayOf("播放队列", "加入歌单", "下载到本地（本机设备）", "分享", "下载管理")
        androidx.appcompat.app.AlertDialog.Builder(this)
            .setItems(items) { _, which ->
                when (which) {
                    0 -> showQueue()
                    1 -> addCurrentToPlaylist()
                    2 -> downloadCurrent()
                    3 -> shareCurrent()
                    4 -> startActivity(Intent(this, DownloadManagerActivity::class.java))
                }
            }.show()
    }

    private fun showQueue() {
        val items = PlaybackManager.queueTracks()
        if (items.isEmpty()) {
            Ui.toast(this, "播放队列为空")
            return
        }
        val s = PlaybackManager.snapshot()
        val view = layoutInflater.inflate(R.layout.dialog_play_queue, null)
        view.findViewById<TextView>(R.id.queue_title).text = "播放队列（${items.size} 首）"
        view.findViewById<TextView>(R.id.queue_sub).text = "点击曲目切换 · 正在播放：${s.title}"
        val list = view.findViewById<RecyclerView>(R.id.queue_list)
        var dialog: Dialog? = null
        val pad = (14 * resources.displayMetrics.density).toInt()
        val adapter = object : RecyclerView.Adapter<QueueVH>() {
            override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): QueueVH =
                QueueVH(TextView(parent.context).apply {
                    textSize = resources.getDimension(R.dimen.text_body) / resources.displayMetrics.scaledDensity
                    setPadding(pad, pad / 2, pad, pad / 2)
                    minimumHeight = (52 * resources.displayMetrics.density).toInt()
                    typeface = android.graphics.Typeface.MONOSPACE
                    gravity = Gravity.CENTER_VERTICAL
                    layoutParams = RecyclerView.LayoutParams(
                        RecyclerView.LayoutParams.MATCH_PARENT, RecyclerView.LayoutParams.WRAP_CONTENT
                    )
                })

            override fun onBindViewHolder(holder: QueueVH, position: Int) {
                val t = items[position]
                val active = t.id == s.trackId
                holder.text.text = if (active) "▶  ${t.displayTitle} — ${t.displayArtist}"
                else "%02d  ${t.displayTitle} — ${t.displayArtist}".format(position + 1)
                holder.text.setTextColor(Skin.resolve(holder.text.context, if (active) R.color.accent else R.color.text_main))
                holder.text.setOnClickListener {
                    PlaybackManager.playTrack(t.id)
                    dialog?.dismiss()
                }
                holder.text.setOnLongClickListener {
                    val opts = arrayOf("上移", "下移", "从队列移除")
                    androidx.appcompat.app.AlertDialog.Builder(holder.text.context)
                        .setTitle(t.displayTitle)
                        .setItems(opts) { _, which ->
                            when (which) {
                                0 -> PlaybackManager.moveQueueItem(position, position - 1)
                                1 -> PlaybackManager.moveQueueItem(position, position + 1)
                                else -> PlaybackManager.removeFromQueue(position)
                            }
                            dialog?.dismiss(); showQueue()
                        }.show()
                    true
                }
            }

            override fun getItemCount(): Int = items.size
        }
        list.layoutManager = LinearLayoutManager(this)
        list.adapter = adapter
        dialog = Dialog(this).apply {
            requestWindowFeature(Window.FEATURE_NO_TITLE)
            setContentView(view)
            setCanceledOnTouchOutside(true)
            window?.let { w ->
                val lp = WindowManager.LayoutParams().apply {
                    copyFrom(w.attributes)
                    width = (resources.displayMetrics.widthPixels * 0.88f).toInt()
                    height = (resources.displayMetrics.heightPixels * 0.72f).toInt()
                    gravity = Gravity.CENTER
                    dimAmount = 0.65f
                }
                w.attributes = lp
            }
            view.findViewById<View>(R.id.queue_close).setOnClickListener { dismiss() }
            view.findViewById<View>(R.id.queue_shuffle).setOnClickListener {
                val cur = PlaybackManager.snapshot().mode
                PlaybackManager.setMode(if (cur == PlayMode.SHUFFLE) PlayMode.LOOP_ALL else PlayMode.SHUFFLE)
                Ui.toast(this@PlayerActivity, "随机播放已切换")
            }
            view.findViewById<View>(R.id.queue_clear).setOnClickListener {
                androidx.appcompat.app.AlertDialog.Builder(this@PlayerActivity)
                    .setTitle("清空队列？").setMessage("将停止播放并清空播放队列。")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("清空") { _, _ -> PlaybackManager.clearQueue(); dismiss() }
                    .show()
            }
        }
        dialog.show()
    }

    class QueueVH(val text: TextView) : RecyclerView.ViewHolder(text)

    /** 第九轮底部行「加入歌单」：多选歌单批量加入（openspot Add 弹窗规格）。 */
    private fun addCurrentToPlaylist() {
        val s = PlaybackManager.snapshot()
        if (!s.hasTrack) { Ui.toast(this, "暂无可加入歌单的曲目"); return }
        val playlists = App.db.playlists()
        if (playlists.isEmpty()) { Ui.toast(this, "请先在「音乐库 → 我创建的歌单」新建一个歌单"); return }
        val checked = BooleanArray(playlists.size)
        androidx.appcompat.app.AlertDialog.Builder(this)
            .setTitle("加入歌单")
            .setMultiChoiceItems(playlists.map { it.name }.toTypedArray(), checked) { _, which, isChecked -> checked[which] = isChecked }
            .setNegativeButton("取消", null)
            .setPositiveButton("完成") { _, _ ->
                var n = 0
                playlists.forEachIndexed { i, pl -> if (checked[i]) { App.db.addToPlaylist(pl.id, listOf(s.trackId)); n++ } }
                Ui.toast(this, if (n > 0) "已加入 $n 个歌单" else "未选择歌单")
            }.show()
    }

    /** 第九轮底部行「分享」：系统分享曲目信息（本地文件可分享时附文件流）。 */
    private fun shareCurrent() {
        val s = PlaybackManager.snapshot()
        if (!s.hasTrack) { Ui.toast(this, "暂无可分享的曲目"); return }
        val text = "正在听《${s.title}》— ${s.artist}（古四音乐）"
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, s.title)
            putExtra(Intent.EXTRA_TEXT, text)
        }
        startActivity(Intent.createChooser(send, "分享当前曲目"))
    }

    /** 下载当前在线曲目到本机文件夹，并登记为本地曲库曲目。 */
    private fun downloadCurrent() {
        val s = PlaybackManager.snapshot()
        if (!s.hasTrack) {
            Ui.toast(this, "暂无可下载的曲目")
            return
        }
        val track = App.db.getTrack(s.trackId)
        if (track == null || track.source != Track.SOURCE_ONLINE) {
            Ui.toast(this, "该曲目已在本地曲库中")
            return
        }
        Ui.toast(this, "正在下载「${track.displayTitle}」…")
        Downloader.downloadAsync(this, track.id, onProgress = {}) { r ->
            if (isDestroyed || isFinishing) return@downloadAsync
            if (r == null) {
                Ui.toast(this, "下载失败，请检查网络或数据源")
            } else {
                Ui.toast(this, if (r.alreadyExists) "已下载过：${r.file.name}"
                else "已下载到「${Downloader.DOWNLOAD_FOLDER}」：${r.file.name}")
            }
        }
    }
}
