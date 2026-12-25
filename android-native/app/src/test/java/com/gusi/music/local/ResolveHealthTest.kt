package com.gusi.music.local

import com.gusi.music.local.model.PlayMode
import com.gusi.music.local.model.Track
import com.gusi.music.local.online.EndpointHealth
import com.gusi.music.local.online.FmEngine
import com.gusi.music.local.online.Http
import com.gusi.music.local.online.OnlineRepository
import com.gusi.music.local.online.OnlineResolvePolicy
import com.gusi.music.local.online.PlayUrlCache
import com.gusi.music.local.online.SourceHealth
import com.gusi.music.local.playback.PlaybackQueue
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 解析缓存、坏端点熔断、探活媒体证据、FM 非对称 TTL 与失败跳歌的纯逻辑回归。 */
class ResolveHealthTest {

    @Test
    fun playUrlCacheHitsWithinTtlAndInvalidatesOnError() {
        PlayUrlCache.clear()
        val t0 = 1_000_000L
        PlayUrlCache.put("wy", "123", "https://cdn/a.m4a", "[]", "内置:wy", t0)
        assertNotNull(PlayUrlCache.get("wy", "123", t0 + 179_999))
        assertEquals("https://cdn/a.m4a", PlayUrlCache.get("wy", "123", t0 + 1_000)!!.url)
        assertNull(PlayUrlCache.get("wy", "123", t0 + 180_000))
        PlayUrlCache.put("wy", "123", "https://cdn/a.m4a", "[]", "内置:wy", t0)
        PlayUrlCache.invalidate("wy", "123")
        assertNull(PlayUrlCache.get("wy", "123", t0))
    }

    @Test
    fun circuitBreakerCooldownAfterConsecutiveFailuresAndRecoversOnSuccess() {
        var clock = 10_000L
        val h = EndpointHealth { clock }
        val k = SourceHealth.jsKey("js:sixyin")
        h.recordFailure(k, clock)
        h.recordFailure(k, clock)
        assertFalse("2 次失败仍在半开窗口", h.isCooling(k, clock))
        assertEquals(3, h.recordFailure(k, clock))
        assertTrue("连续 3 次失败后进入冷却", h.isCooling(k, clock))
        assertTrue("冷却期内不再调用坏脚本", h.isCooling(k, clock + OnlineResolvePolicy.CIRCUIT_COOLDOWN_MS - 1))
        assertFalse("冷却到期后半开重试", h.isCooling(k, clock + OnlineResolvePolicy.CIRCUIT_COOLDOWN_MS))
        h.recordFailure(k, clock + OnlineResolvePolicy.CIRCUIT_COOLDOWN_MS)
        h.recordSuccess(k)
        assertEquals(0, h.failures(k))
        assertFalse(h.isCooling(k, clock))
    }

    @Test
    fun probeRequiresMediaEvidenceAndAcceptsSodaM4a() {
        assertTrue(Http.isPlayableAudio(200, "audio/mpeg", "https://cdn/a.mp3"))
        assertTrue(Http.isPlayableAudio(206, "audio/mp4", "https://cdn/a.m4a"))
        assertTrue(Http.isPlayableAudio(200, "video/mp4", "https://cdn/stream", audioExt = "m4a"))
        assertTrue(Http.isPlayableAudio(206, "application/octet-stream", "https://cdn/song.mp3"))
        assertFalse(Http.isPlayableAudio(404, "audio/mpeg", "https://cdn/a.mp3"))
        assertFalse(Http.isPlayableAudio(200, "text/html; charset=utf-8", "https://bad/404"))
        assertFalse(Http.isPlayableAudio(200, "application/json", "https://bad/api"))
        assertFalse(Http.isPlayableAudio(200, "video/mp4", "https://cdn/watch/12345"))
    }

    @Test
    fun fmDegradationUsesShortFailTtlAndFastRecovery() {
        val t0 = 1_000_000L
        val okProbe = FmEngine.ProbeState(t0, true)
        val failProbe = FmEngine.ProbeState(t0, false)
        assertTrue(FmEngine.probeCacheValid(okProbe, t0 + 30 * 60_000 - 1))
        assertFalse(FmEngine.probeCacheValid(okProbe, t0 + 30 * 60_000))
        assertTrue(FmEngine.probeCacheValid(failProbe, t0 + 3 * 60_000 - 1))
        assertFalse("失败态 3 分钟后自动重探，不做半小时降级", FmEngine.probeCacheValid(failProbe, t0 + 3 * 60_000))
        val live = FmEngine.ChannelCache(emptyList(), t0, false)
        val fallback = FmEngine.ChannelCache(emptyList(), t0, true)
        assertTrue(FmEngine.channelCacheValid(live, t0 + 60 * 60_000 - 1))
        assertTrue(FmEngine.channelCacheValid(fallback, t0 + 10 * 60_000 - 1))
        assertFalse("兜底目录仅缓存 10 分钟", FmEngine.channelCacheValid(fallback, t0 + 10 * 60_000))
    }

    @Test
    fun queueLookaheadAndErrorSkipAvoidRetryLoop() {
        val q = PlaybackQueue(mutableListOf(1L, 2L, 3L), 0, PlayMode.LOOP_ONE)
        assertEquals(2L, q.peek(1))
        assertEquals(3L, q.peek(2))
        assertNull(q.peek(3))
        assertEquals(1L, q.next(auto = true))
        assertEquals(2L, q.nextForError())
        assertEquals(3L, q.nextForError())
        assertNull(q.nextForError())
    }

    @Test
    fun songFromTrackRestoresPendingOnlineSong() {
        val t = Track(
            uri = "pending://soda:123456",
            title = "晴天", artist = "周杰伦", album = "叶惠美",
            source = Track.SOURCE_ONLINE, sourceKey = "soda:123456", rate = 0.8f,
        )
        val s = OnlineRepository.songFromTrack(t)
        assertNotNull(s)
        assertEquals("soda", s!!.source)
        assertEquals("123456", s.id)
        assertEquals(0.8f, s.rate)
        assertNull(OnlineRepository.songFromTrack(t.copy(sourceKey = "")))
    }
}
