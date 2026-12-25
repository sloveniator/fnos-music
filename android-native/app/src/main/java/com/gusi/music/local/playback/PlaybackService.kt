package com.gusi.music.local.playback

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
    private var current: Track? = null
    private val queue = PlaybackQueue()
    private var focusGranted = false
    private var seeking = false
    private var lastSavedAt = 0L
    private var consecutiveErrors = 0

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
        saveQueue()
        val id = queue.currentId
        if (id != null) playById(id)
        else notifyState()
    }

    fun playTrack(trackId: Long, contextIds: List<Long>? = null) {
        if (contextIds != null && trackId in contextIds) {
            queue.set(contextIds, contextIds.indexOf(trackId), queue.mode)
            saveQueue()
        } else if (!queue.moveTo(trackId)) {
            queue.add(listOf(trackId))
            queue.moveTo(trackId)
            saveQueue()
        }
        playById(trackId)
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
        player?.pause()
        current?.let { App.db.updatePlayPos(it.id, player?.currentPosition?.toLong() ?: 0L) }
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
        seeking = true
        p.seekTo(ms.coerceIn(0, p.duration.toLong()).toInt())
        seeking = false
        notifyState()
    }

    fun setMode(mode: PlayMode) {
        queue.mode = mode
        saveQueue()
        notifyState()
    }

    fun appendToQueue(trackId: Long) {
        queue.add(listOf(trackId))
        saveQueue()
        notifyState()
    }

    fun removeFromQueue(index: Int) {
        queue.removeAt(index)
        saveQueue()
        notifyState()
    }

    fun queueTracks(): List<Track> = queue.ids.mapNotNull { App.db.getTrack(it) }

    fun snapshot(): PlaybackSnapshot {
        val t = current
        return PlaybackSnapshot(
            trackId = t?.id ?: -1,
            title = t?.displayTitle.orEmpty(),
            artist = t?.displayArtist.orEmpty(),
            album = t?.displayAlbum.orEmpty(),
            uri = t?.uri.orEmpty(),
            lyricsPath = t?.lyricsPath,
            playing = player?.isPlaying == true,
            positionMs = player?.currentPosition?.toLong() ?: 0L,
            durationMs = player?.duration?.toLong() ?: t?.durationMs ?: 0L,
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
        val track = App.db.getTrack(id) ?: return
        if (track.deleted) return
        if (track.uri.startsWith(PENDING_SCHEME, true)) {
            resolvePending(track)
            return
        }
        val sameTrack = current?.id == track.id
        if (sameTrack && player != null) {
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
                val resumeAt = if (App.db.getSetting("remember_pos", "1") == "1" && track.playPos > 0 && track.playPos < mp.duration - 2000) {
                    track.playPos
                } else 0L
                if (resumeAt > 0) mp.seekTo(resumeAt.toInt())
                if (track.rate in 0.1f..3f) mp.playbackParams = android.media.PlaybackParams().setSpeed(track.rate)
                mp.start()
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
        try {
            if (track.uri.startsWith("http://", true) || track.uri.startsWith("https://", true)) {
                p.setDataSource(applicationContext, Uri.parse(track.uri), parseHeaders(track.headers))
            } else {
                p.setDataSource(applicationContext, Uri.parse(track.uri))
            }
            p.prepareAsync()
        } catch (_: Exception) {
            releasePlayer()
            notifyState()
        }
        updatePlaybackState()
        notifyState()
    }

    /** 惰性解析 pending:// 曲目：只在轮到该曲时解析，避免整队列串行预解析拖慢起播。 */
    private fun resolvePending(track: Track) {
        current = track
        updatePlaybackState()
        notifyState()
        thread(name = "resolve-pending") {
            val song = OnlineRepository.songFromTrack(track) ?: return@thread
            val r = runCatching { OnlineRepository.resolve(App.db, song) }.getOrNull()
            if (r == null) {
                if (current?.id == track.id) handler.post { skipOnError() }
                return@thread
            }
            val lyric = OnlineRepository.lyric(App.db, song, r.via)
            App.db.updateOnlinePlayUrl(track.id, r.url, r.headers, lyric.merged())
            if (current?.id == track.id) handler.post { playById(track.id) }
        }
    }

    /** 起播后后台预热后续最多 2 首：直链写入缓存与曲库，切歌不再等待长超时探活。 */
    private fun prefetchNext() {
        thread(name = "prefetch-next") {
            for (offset in 1..2) {
                val id = synchronized(queue) { queue.peek(offset) } ?: break
                val t = App.db.getTrack(id) ?: continue
                if (!t.uri.startsWith(PENDING_SCHEME, true)) continue
                val song = OnlineRepository.songFromTrack(t) ?: continue
                val r = runCatching { OnlineRepository.resolve(App.db, song) }.getOrNull() ?: continue
                val lyric = OnlineRepository.lyric(App.db, song, r.via)
                App.db.updateOnlinePlayUrl(t.id, r.url, r.headers, lyric.merged())
            }
        }
    }

    /** 播放失败：清坏直链缓存并直接跳下一首，不原地重试同一 URL、不触发长预算重解析。 */
    private fun skipOnError() {
        val failed = current ?: return
        val song = OnlineRepository.songFromTrack(failed)
        if (failed.source == Track.SOURCE_ONLINE) {
            OnlineRepository.invalidatePlayUrl(song?.source.orEmpty(), song?.id.orEmpty(), failed.uri)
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
        requestFocus()
        p.start()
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

    private fun releasePlayer() {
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
        private const val MAX_CONSECUTIVE_ERRORS = 5
        const val CHANNEL_ID = "gusi_playback"
        const val NOTIF_ID = 2026
        const val ACTION_TOGGLE = "com.gusi.music.local.TOGGLE"
        const val ACTION_NEXT = "com.gusi.music.local.NEXT"
        const val ACTION_PREV = "com.gusi.music.local.PREV"
        const val ACTION_STOP = "com.gusi.music.local.STOP"
    }
}
