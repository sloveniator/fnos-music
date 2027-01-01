package com.gusi.music.local.playback

import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.ServiceConnection
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Binder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.view.animation.DecelerateInterpolator
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.model.PlayMode
import com.gusi.music.local.model.Track
import com.gusi.music.local.online.OnlineRepository
import com.gusi.music.local.ui.MainActivity
import com.gusi.music.local.ui.Ui
import kotlin.concurrent.thread

/** 原生播放前台服务：MediaPlayer + MediaSessionCompat + 通知栏/锁屏/线控 + 音频焦点。 */
class PlaybackService : Service() {

    private val binder = LocalBinder()
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var audioManager: AudioManager
    private lateinit var notificationManager: NotificationManager
    private lateinit var mediaSession: MediaSessionCompat
    private var player: MediaPlayer? = null
    /** 仅 onPrepared 之后为 true；PREPARING/IDLE 状态读取 duration/currentPosition 会触发 native error(-38,0)。 */
    private var playerReady = false
    private var current: Track? = null
    /** player 实际持有数据源的曲目 id；current 在进入惰性解析时就可能已指向目标曲，不能据此判定可复用播放器。 */
    private var activePlayerTrackId: Long? = null
    /** 每次显式切歌递增，用于丢弃迟到的惰性解析结果，避免覆盖用户最新选择。 */
    private var requestSeq = 0
    private val queue = PlaybackQueue()
    private var focusGranted = false
    private var seeking = false
    private var lastSavedAt = 0L
    private var consecutiveErrors = 0
    private var stallRetryTrackId = -1L // 第十五轮断流续播：同曲只换源重试一次
    /** 试听/截断片段直链仅缓存 30s，过期后重播清库重解析以争取完整整曲。 */
    private val previewExpireAt = HashMap<Long, Long>()
    /** 切歌 / 恢复播放时的音量淡入淡出，消除 DSP 效果器启用瞬态造成的破音。 */
    private var fadeAnimator: ValueAnimator? = null

    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        when (change) {
            AudioManager.AUDIOFOCUS_LOSS, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> pause()
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> player?.setVolume(0.25f, 0.25f)
            AudioManager.AUDIOFOCUS_GAIN -> player?.setVolume(1f, 1f)
        }
    }

    private val headsetReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_HEADSET_PLUG && intent.getIntExtra("state", -1) == 0) {
                pause()
            }
        }
    }

    private val tick = object : Runnable {
        override fun run() {
            if (player?.isPlaying == true) {
                val pos = player?.currentPosition?.toLong() ?: 0L
                val now = System.currentTimeMillis()
                if (now - lastSavedAt > 5000) {
                    current?.let { App.db.updatePlayPos(it.id, pos) }
                    lastSavedAt = now
                }
                notifyState()
                handler.postDelayed(this, 500)
            }
        }
    }

    inner class LocalBinder : Binder() {
        fun service(): PlaybackService = this@PlaybackService
    }

    override fun onCreate() {
        super.onCreate()
        audioManager = getSystemService(AUDIO_SERVICE) as AudioManager
        notificationManager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26) {
            notificationManager.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "播放控制", NotificationManager.IMPORTANCE_LOW).apply {
                    setShowBadge(false)
                }
            )
        }
        mediaSession = MediaSessionCompat(this, "GusiMusicLocal").apply {
            setFlags(MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS or MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS)
            setCallback(SessionCallback())
        }
        registerReceiver(headsetReceiver, IntentFilter(Intent.ACTION_HEADSET_PLUG))
        restoreQueue()
        refreshPersonalization()
    }

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onUnbind(intent: Intent?): Boolean {
        // 解绑后不自动停止，通知栏仍可控制播放
        return true
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        runCatching { unregisterReceiver(headsetReceiver) }
        mediaSession.release()
        releasePlayer()
        abandonFocus()
        super.onDestroy()
    }

    // ---------------- 外部指令 ----------------

    fun setQueue(trackIds: List<Long>, startIndex: Int = 0, mode: PlayMode = queue.mode) {
        queue.set(trackIds, startIndex, mode)
        refreshPersonalization()
        saveQueue()
        val id = queue.currentId
        if (id != null) playById(id)
        else notifyState()
    }

    fun playTrack(trackId: Long, contextIds: List<Long>? = null) {
        if (contextIds != null && trackId in contextIds) {
            queue.set(contextIds, contextIds.indexOf(trackId), queue.mode)
            refreshPersonalization()
            saveQueue()
        } else if (!queue.moveTo(trackId)) {
            queue.add(listOf(trackId))
            queue.moveTo(trackId)
            refreshPersonalization()
            saveQueue()
        }
        playById(trackId)
    }

    /** 喜欢/不喜欢/标签/账号切换后立即刷新队列权重，随机切歌即时生效。 */
    fun refreshPersonalization() {
        val ids = queue.ids
        if (ids.isEmpty()) return
        val engine = RecommendationEngine.fromDatabase(App.db, App.db.activeAccountId(), ids)
        queue.updateWeights(engine.weights(ids))
    }

    fun playPause() {
        if (player?.isPlaying == true) pause() else {
            if (current == null) {
                queue.next(auto = false)?.let { playById(it) }
            } else resume()
        }
    }

    fun play() = resume()

    fun pause() {
        if (playerReady) {
            player?.pause()
            current?.let { App.db.updatePlayPos(it.id, player?.currentPosition?.toLong() ?: 0L) }
        }
        mediaSession.isActive = false
        handler.removeCallbacks(tick)
        updatePlaybackState()
        updateNotification()
        notifyState()
    }

    fun next() {
        val id = queue.next(auto = false) ?: return
        playById(id)
    }

    fun prev() {
        val id = queue.prev() ?: return
        playById(id)
    }

    fun seekTo(ms: Long) {
        val p = player ?: return
        if (!playerReady) return
        seeking = true
        val max = runCatching { p.duration.toLong() }.getOrDefault(current?.durationMs ?: 0L)
        p.seekTo(ms.coerceIn(0, max).toInt())
        seeking = false
        notifyState()
    }

    fun setMode(mode: PlayMode) {
        queue.mode = mode
        saveQueue()
        notifyState()
    }

    fun appendToQueue(trackId: Long) = appendToQueue(listOf(trackId))

    fun appendToQueue(trackIds: Collection<Long>) {
        if (trackIds.isEmpty()) return
        queue.add(trackIds.toList())
        refreshPersonalization()
        saveQueue()
        notifyState()
    }

    fun removeFromQueue(index: Int) {
        queue.removeAt(index)
        saveQueue()
        notifyState()
    }

    fun queueTracks(): List<Track> = queue.ids.mapNotNull { App.db.getTrack(it) }

    fun moveQueueItem(from: Int, to: Int) {
        if (queue.moveItem(from, to)) { saveQueue(); notifyState() }
    }

    fun clearQueue() {
        queue.clear()
        current = null
        playerReady = false
        runCatching { player?.stop() }
        saveQueue()
        notifyState()
    }

    fun snapshot(): PlaybackSnapshot {
        val t = current
        return PlaybackSnapshot(
            trackId = t?.id ?: -1,
            title = t?.displayTitle.orEmpty(),
            artist = t?.displayArtist.orEmpty(),
            album = t?.displayAlbum.orEmpty(),
            uri = t?.effectiveUri.orEmpty(),
            lyricsPath = t?.lyricsPath,
            playing = player?.isPlaying == true,
            positionMs = if (playerReady) player?.currentPosition?.toLong() ?: 0L else 0L,
            durationMs = snapshotDuration(playerReady, t?.durationMs ?: 0L) { player?.duration ?: 0 },
            mode = queue.mode,
            queueSize = queue.size,
            queueIndex = queue.index,
            rate = t?.rate ?: 1f,
            pic = t?.pic.orEmpty(),
            lyricText = t?.lyricText.orEmpty(),
            source = t?.source.orEmpty(),
        )
    }

    // ---------------- 内部播放 ----------------

    private fun playById(id: Long) {
        val seq = ++requestSeq
        val track = expireStalePreview(App.db.getTrack(id) ?: return)
        if (track.deleted) return
        // uri 是稳定身份（pending://source:id），直链单独存 playUrl；
        // 只有尚未回填直链时才进入惰性解析，否则会无限重入 resolvePending 而永不起播。
        if (shouldResolvePending(track)) {
            resolvePending(track, seq)
            return
        }
        if (shouldReusePlayer(track.id, activePlayerTrackId, player != null)) {
            resume()
            return
        }
        current = track
        consecutiveErrors = 0
        releasePlayer()
        val p = MediaPlayer().apply {
            setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build()
            )
            setWakeMode(applicationContext, PowerManager.PARTIAL_WAKE_LOCK)
            setOnPreparedListener { mp ->
                // 0 音量起播 → 效果器禁用态配置 → start → 启用 → 淡入，避免切歌时 DSP 瞬态破音
                mp.setVolume(0f, 0f)
                AudioFx.prepare(mp.audioSessionId)
                playerReady = true
                val resumeAt = if (App.db.getSetting("remember_pos", "1") == "1" && track.playPos > 0 && track.playPos < mp.duration - 2000) {
                    track.playPos
                } else 0L
                if (resumeAt > 0) mp.seekTo(resumeAt.toInt())
                if (track.rate in 0.1f..3f) mp.playbackParams = android.media.PlaybackParams().setSpeed(track.rate)
                mp.start()
                AudioFx.activate()
                fadeIn(mp, 180L)
                App.db.markPlayed(track.id, resumeAt)
                mediaSession.isActive = true
                requestFocus()
                updateNotification()
                handler.removeCallbacks(tick)
                handler.post(tick)
                notifyState()
                prefetchNext()
            }
            setOnCompletionListener {
                current?.let { App.db.updatePlayPos(it.id, 0) }
                val nextId = queue.next(auto = true)
                if (nextId != null) playById(nextId) else {
                    mediaSession.isActive = false
                    updatePlaybackState()
                    updateNotification()
                    notifyState()
                }
            }
            setOnErrorListener { _, _, _ ->
                skipOnError()
                true
            }
        }
        player = p
        activePlayerTrackId = track.id
        val mediaUri = track.effectiveUri
        try {
            // http(s) 时 framework 捕获 ContentResolver 的 FileNotFoundException 后
            // 内部回退到 setDataSource(uri.toString(), headers)，headers 会正常带入。
            p.setDataSource(applicationContext, Uri.parse(mediaUri), parseHeaders(track.headers))
            p.prepareAsync()
        } catch (_: Exception) {
            releasePlayer()
            notifyState()
        }
        updatePlaybackState()
        notifyState()
    }

    /** 记录片段直链的过期时间；完整整曲立即清除标记。 */
    private fun markPreview(trackId: Long, complete: Boolean) {
        if (complete) previewExpireAt.remove(trackId)
        else previewExpireAt[trackId] = System.currentTimeMillis() + PREVIEW_RESOLVE_TTL_MS
    }

    /** 片段直链缓存过期后清库重解析，避免一次试听片段永久钉死该曲的播放时长。 */
    private fun expireStalePreview(track: Track): Track {
        val until = previewExpireAt[track.id] ?: return track
        if (System.currentTimeMillis() < until) return track
        previewExpireAt.remove(track.id)
        if (track.playUrl.isBlank()) return track
        OnlineRepository.invalidatePlayUrl(
            track.source,
            track.sourceKey.substringBefore(':'),
            track.playUrl,
        )
        App.db.clearOnlinePlayUrl(track.id)
        return App.db.getTrack(track.id) ?: track
    }

    /** 惰性解析 pending:// 曲目：先停掉旧播放器，再只解析当前请求，避免旧曲继续出声或迟到结果覆盖新选择。 */
    private fun resolvePending(track: Track, seq: Int) {
        releasePlayer()
        mediaSession.isActive = false
        current = track
        updatePlaybackState()
        updateNotification()
        notifyState()
        thread(name = "resolve-pending") {
            val song = OnlineRepository.songFromTrack(track) ?: return@thread
            val r = runCatching { OnlineRepository.resolve(App.db, song) }.getOrNull()
            if (seq != requestSeq || current?.id != track.id) return@thread
            if (r == null) {
                handler.post { if (seq == requestSeq) failExplicitSwitch() }
                return@thread
            }
            val lyric = OnlineRepository.lyric(App.db, song, r.via)
            if (seq != requestSeq || current?.id != track.id) return@thread
            // 行可能已被新开台/重新入库替换或已回填，只回填同一身份且仍待解析的行
            val latest = App.db.getTrack(track.id)
            if (latest != null && latest.sourceKey == track.sourceKey && shouldResolvePending(latest)) {
                App.db.updateOnlinePlayUrl(track.id, r.url, r.headers, lyric.merged())
                markPreview(track.id, r.complete)
            }
            handler.post {
                if (seq == requestSeq && current?.id == track.id) playById(track.id)
            }
        }
    }

    /** 显式切到某首在线曲但解析失败：停在原处提示，不沿旧歌单继续自动播放。 */
    private fun failExplicitSwitch() {
        releasePlayer()
        mediaSession.isActive = false
        updatePlaybackState()
        updateNotification()
        notifyState()
        Ui.toast(this, "该曲目暂不可播放，请换一首或检查网络")
    }

    /** 起播后后台预热后续最多 2 首：直链写入缓存与曲库，切歌不再等待长超时探活。 */
    private fun prefetchNext() {
        thread(name = "prefetch-next") {
            for (offset in 1..2) {
                val id = synchronized(queue) { queue.peek(offset) } ?: break
                val t = App.db.getTrack(id) ?: continue
                if (!shouldResolvePending(t)) continue
                val song = OnlineRepository.songFromTrack(t) ?: continue
                val r = runCatching { OnlineRepository.resolve(App.db, song) }.getOrNull() ?: continue
                val lyric = OnlineRepository.lyric(App.db, song, r.via)
                val latest = App.db.getTrack(t.id)
                if (latest != null && latest.sourceKey == t.sourceKey && shouldResolvePending(latest)) {
                    App.db.updateOnlinePlayUrl(t.id, r.url, r.headers, lyric.merged())
                    markPreview(t.id, r.complete)
                }
            }
        }
    }

    /** 播放失败：清坏直链缓存并直接跳下一首，不原地重试同一 URL、不触发长预算重解析。 */
    private fun skipOnError() {
        val failed = current ?: return
        // 第十五轮断流续播：已播 >5s 后断流（直链过期/抖动），清坏链同曲重走
        // 服务端解析链（内置优先→洛雪兜底）换链并从断点续播，只试一次；
        // 起播即失败仍直接跳下一首。
        val pos = runCatching { player?.currentPosition?.toLong() ?: 0L }.getOrDefault(0L)
        if (failed.source == Track.SOURCE_ONLINE && pos > 5000 && stallRetryTrackId != failed.id) {
            stallRetryTrackId = failed.id
            val song = OnlineRepository.songFromTrack(failed)
            OnlineRepository.invalidatePlayUrl(song?.source.orEmpty(), song?.id.orEmpty(), failed.effectiveUri)
            if (failed.playUrl.isNotBlank()) App.db.clearOnlinePlayUrl(failed.id)
            App.db.updatePlayPos(failed.id, pos)
            releasePlayer()
            Ui.toast(this, "播放中断，正在换源续播…")
            playById(failed.id)
            return
        }
        val song = OnlineRepository.songFromTrack(failed)
        if (failed.source == Track.SOURCE_ONLINE) {
            OnlineRepository.invalidatePlayUrl(song?.source.orEmpty(), song?.id.orEmpty(), failed.effectiveUri)
            // 清空坏直链，使重播/切回该曲时能重新解析，而不是再次命中同一死链
            if (failed.playUrl.isNotBlank()) App.db.clearOnlinePlayUrl(failed.id)
        }
        releasePlayer()
        consecutiveErrors++
        if (consecutiveErrors > MAX_CONSECUTIVE_ERRORS) {
            mediaSession.isActive = false
            updatePlaybackState()
            updateNotification()
            notifyState()
            Ui.toast(this, "连续多首无法播放，已暂停，请检查网络或更新数据源")
            return
        }
        val nextId = synchronized(queue) { queue.nextForError() }
        if (nextId != null) playById(nextId) else {
            mediaSession.isActive = false
            updatePlaybackState()
            updateNotification()
            notifyState()
        }
    }

    private fun resume() {
        val p = player
        if (p == null) {
            queue.currentId?.let { playById(it) }
            return
        }
        if (!playerReady) return
        requestFocus()
        p.setVolume(0f, 0f)
        p.start()
        AudioFx.activate()
        fadeIn(p, 120L)
        mediaSession.isActive = true
        updateNotification()
        handler.removeCallbacks(tick)
        handler.post(tick)
        notifyState()
    }

    private fun requestFocus() {
        if (focusGranted) return
        val res = audioManager.requestAudioFocus(
            focusListener,
            AudioManager.STREAM_MUSIC,
            AudioManager.AUDIOFOCUS_GAIN,
        )
        focusGranted = res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    }

    private fun abandonFocus() {
        if (focusGranted) {
            audioManager.abandonAudioFocus(focusListener)
            focusGranted = false
        }
    }

    /** 0→1 音量淡入：DSP 启用后以 120–180ms 平缓抬升增益，抑制切歌瞬态爆音。 */
    private fun fadeIn(target: MediaPlayer, durationMs: Long) {
        fadeAnimator?.cancel()
        fadeAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = durationMs
            interpolator = DecelerateInterpolator()
            addUpdateListener { a ->
                val v = a.animatedValue as Float
                runCatching { if (player === target) target.setVolume(v, v) }
            }
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: android.animation.Animator) {
                    if (player === target) runCatching { target.setVolume(1f, 1f) }
                }
            })
            start()
        }
    }

    private fun releasePlayer() {
        fadeAnimator?.cancel()
        fadeAnimator = null
        playerReady = false
        activePlayerTrackId = null
        // 先静音旧播放器、再关闭并释放效果，最后 release，清除混响尾音与效果拆除爆音
        runCatching { player?.setVolume(0f, 0f) }
        AudioFx.suspend()
        player?.release()
        player = null
    }

    /** 解析 Track.headers（JSON 数组 [[name,value],...]）为 MediaPlayer 所需 HTTP 头。 */
    private fun parseHeaders(raw: String): HashMap<String, String> {
        val out = HashMap<String, String>()
        runCatching {
            val arr = org.json.JSONArray(raw)
            for (i in 0 until arr.length()) {
                val pair = arr.optJSONArray(i) ?: continue
                if (pair.length() >= 2) out[pair.optString(0)] = pair.optString(1)
            }
        }
        return out
    }

    // ---------------- 通知栏与 MediaSession ----------------

    private fun updatePlaybackState() {
        val s = snapshot()
        val state = if (s.playing) PlaybackStateCompat.STATE_PLAYING else PlaybackStateCompat.STATE_PAUSED
        val actions = PlaybackStateCompat.ACTION_PLAY or
            PlaybackStateCompat.ACTION_PAUSE or
            PlaybackStateCompat.ACTION_PLAY_PAUSE or
            PlaybackStateCompat.ACTION_SKIP_TO_NEXT or
            PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or
            PlaybackStateCompat.ACTION_SEEK_TO
        mediaSession.setPlaybackState(
            PlaybackStateCompat.Builder()
                .setState(state, s.positionMs, 1f)
                .setActions(actions)
                .build()
        )
        mediaSession.setMetadata(
            MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, s.title)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, s.artist)
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, s.album)
                .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, s.durationMs)
                .build()
        )
    }

    private fun actionIntent(action: String): PendingIntent {
        val i = Intent(this, PlaybackService::class.java).setAction(action)
        return PendingIntent.getService(this, action.hashCode(), i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun buildNotification(): Notification {
        val s = snapshot()
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val prev = NotificationCompat.Action(R.drawable.ic_notif_prev, "上一首", actionIntent(ACTION_PREV))
        val play = NotificationCompat.Action(
            if (s.playing) R.drawable.ic_notif_pause else R.drawable.ic_notif_play,
            if (s.playing) "暂停" else "播放",
            actionIntent(ACTION_TOGGLE),
        )
        val next = NotificationCompat.Action(R.drawable.ic_notif_next, "下一首", actionIntent(ACTION_NEXT))
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_music)
            .setContentTitle(s.title.ifBlank { "古四音乐·本地版" })
            .setContentText(s.artist)
            .setSubText(s.album)
            .setContentIntent(open)
            .setOnlyAlertOnce(true)
            .setOngoing(s.playing)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .addAction(prev)
            .addAction(play)
            .addAction(next)
            .setStyle(androidx.media.app.NotificationCompat.MediaStyle()
                .setMediaSession(mediaSession.sessionToken)
                .setShowActionsInCompactView(0, 1, 2))
            .build()
    }

    private fun updateNotification() {
        updatePlaybackState()
        if (current == null) {
            stopForeground(STOP_FOREGROUND_REMOVE)
            return
        }
        val n = buildNotification()
        if (player?.isPlaying == true) {
            try {
                ServiceCompat.startForeground(
                    this, NOTIF_ID, n,
                    if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0,
                )
            } catch (_: Exception) {
                startForeground(NOTIF_ID, n)
            }
        } else {
            notificationManager.notify(NOTIF_ID, n)
        }
    }

    private fun notifyState() {
        PlaybackManager.onSnapshot(snapshot())
    }

    private fun saveQueue() {
        App.prefs().edit()
            .putString("queue_ids", queue.ids.joinToString(","))
            .putInt("queue_index", queue.index)
            .putString("queue_mode", queue.mode.name)
            .apply()
    }

    private fun restoreQueue() {
        val raw = App.prefs().getString("queue_ids", "").orEmpty()
        if (raw.isBlank()) return
        val ids = raw.split(',').mapNotNull { it.toLongOrNull() }
        val mode = runCatching { PlayMode.valueOf(App.prefs().getString("queue_mode", "SEQUENTIAL").orEmpty()) }
            .getOrDefault(PlayMode.SEQUENTIAL)
        queue.set(ids, App.prefs().getInt("queue_index", 0), mode)
    }

    inner class SessionCallback : MediaSessionCompat.Callback() {
        override fun onPlay() = resume()
        override fun onPause() = pause()
        override fun onStop() = pause()
        override fun onSkipToNext() = next()
        override fun onSkipToPrevious() = prev()
        override fun onSeekTo(pos: Long) = seekTo(pos)
        override fun onPlayFromMediaId(mediaId: String?, extras: android.os.Bundle?) {
            mediaId?.toLongOrNull()?.let { playTrack(it) }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_TOGGLE -> playPause()
            ACTION_NEXT -> next()
            ACTION_PREV -> prev()
            ACTION_STOP -> {
                pause()
                stopForeground(STOP_FOREGROUND_REMOVE)
            }
        }
        return START_NOT_STICKY
    }

    companion object {
        const val PENDING_SCHEME = "pending://"
        /** 纯逻辑：只有 pending 身份且尚无回填直链时才需要惰性解析，防止回填后循环重入。 */
        internal fun shouldResolvePending(track: Track): Boolean =
            track.uri.startsWith(PENDING_SCHEME, true) && track.playUrl.isBlank()

        /** 仅当播放器实际加载的曲目与目标一致时才允许 resume，防止切歌时复用旧播放器。 */
        internal fun shouldReusePlayer(targetId: Long, playerTrackId: Long?, playerExists: Boolean): Boolean =
            playerExists && playerTrackId == targetId

        /** 未就绪时绝不读取 MediaPlayer.duration，否则 PREPARING/IDLE 状态触发 native error(-38,0)。 */
        internal fun snapshotDuration(ready: Boolean, trackDuration: Long, readPlayer: () -> Int): Long {
            if (!ready) return trackDuration
            val d = runCatching { readPlayer().toLong() }.getOrDefault(0L)
            return if (d > 0) d else trackDuration
        }

        private const val MAX_CONSECUTIVE_ERRORS = 5
        private const val PREVIEW_RESOLVE_TTL_MS = 30_000L
        const val CHANNEL_ID = "gusi_playback"
        const val NOTIF_ID = 2026
        const val ACTION_TOGGLE = "com.gusi.music.local.TOGGLE"
        const val ACTION_NEXT = "com.gusi.music.local.NEXT"
        const val ACTION_PREV = "com.gusi.music.local.PREV"
        const val ACTION_STOP = "com.gusi.music.local.STOP"
    }
}
