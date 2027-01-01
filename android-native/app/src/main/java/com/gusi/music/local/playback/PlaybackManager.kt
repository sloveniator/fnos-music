package com.gusi.music.local.playback

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.IBinder
import com.gusi.music.local.App
import com.gusi.music.local.model.PlayMode

/** 应用侧统一播放入口：绑定本地服务并广播状态快照给所有原生界面。 */
object PlaybackManager {

    private var service: PlaybackService? = null
    private var bound = false
    private val listeners = LinkedHashSet<(PlaybackSnapshot) -> Unit>()

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
            service = (binder as? PlaybackService.LocalBinder)?.service()
            bound = true
            onSnapshot(snapshot())
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            service = null
            bound = false
        }
    }

    fun bind(context: Context) {
        if (bound) return
        try {
            context.bindService(Intent(context, PlaybackService::class.java), connection, Context.BIND_AUTO_CREATE)
        } catch (_: Exception) {
            bound = false
        }
    }

    fun addListener(fn: (PlaybackSnapshot) -> Unit) {
        listeners.add(fn)
        fn(snapshot())
    }

    fun removeListener(fn: (PlaybackSnapshot) -> Unit) = listeners.remove(fn)

    internal fun onSnapshot(s: PlaybackSnapshot) {
        listeners.toList().forEach { runCatching { it(s) } }
    }

    fun snapshot(): PlaybackSnapshot = service?.snapshot() ?: PlaybackSnapshot()

    fun playTrack(trackId: Long, contextIds: List<Long>? = null) = service?.playTrack(trackId, contextIds)

    fun setQueue(ids: List<Long>, startIndex: Int = 0, mode: PlayMode? = null) {
        if (mode != null) service?.setMode(mode)
        service?.setQueue(ids, startIndex, mode ?: PlayMode.SEQUENTIAL)
    }

    fun playPause() = service?.playPause()
    fun play() = service?.play()
    fun pause() = service?.pause()
    fun next() = service?.next()
    fun prev() = service?.prev()
    fun seekTo(ms: Long) = service?.seekTo(ms)
    fun setMode(mode: PlayMode) = service?.setMode(mode)
    fun refreshPersonalization() = service?.refreshPersonalization()
    fun queueTracks(): List<com.gusi.music.local.model.Track> = service?.queueTracks() ?: emptyList()
    fun appendToQueue(trackId: Long) = appendToQueue(listOf(trackId))
    fun appendToQueue(trackIds: Collection<Long>) = service?.appendToQueue(trackIds)
    fun removeFromQueue(index: Int) = service?.removeFromQueue(index)
    fun moveQueueItem(from: Int, to: Int) = service?.moveQueueItem(from, to)
    fun clearQueue() = service?.clearQueue()

    fun ensureService(): PlaybackService? {
        if (!bound) bind(App.context)
        return service
    }
}
