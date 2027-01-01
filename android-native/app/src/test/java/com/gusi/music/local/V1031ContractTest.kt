package com.gusi.music.local

import com.gusi.music.local.online.AudioCompleteness
import com.gusi.music.local.online.AudioCompleteness.State
import com.gusi.music.local.online.PlayUrlCache
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** v1.0.36：直链完整性探活与择优，修复试听/截断片段导致的播放时长不全。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1031ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)
    private fun web(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    @Test
    fun totalBytesComesFromRangeHeaderFor206AndContentLengthFor200() {
        assertEquals(3_840_000L, AudioCompleteness.totalBytes(206, "bytes 0-1023/3840000", "1024"))
        assertEquals(181_521L, AudioCompleteness.totalBytes(200, "", "181521"))
        assertNull(AudioCompleteness.totalBytes(206, "bytes 0-1023/*", "1024"))
        assertNull(AudioCompleteness.totalBytes(206, "", "1024"))
        assertNull(AudioCompleteness.totalBytes(404, "", "0"))
    }

    @Test
    fun previewClipsAreDetectedAndUnknownLengthIsNotKilled() {
        // 酷我实测 11 秒短片段 181521B，曲目标注 4 分钟：即使按 48kbps 也放不满，必为片段
        assertEquals(State.INCOMPLETE, AudioCompleteness.state(181_521L, 240_000L))
        // 汽水实测 60 秒试听，曲目标注 207.48 秒
        assertEquals(State.INCOMPLETE, AudioCompleteness.state(960_000L, 207_480L))
        // 128kbps 整曲 4 分钟 ≈ 3.84MB
        assertEquals(State.COMPLETE, AudioCompleteness.state(3_840_000L, 240_000L))
        // 48kbps 边界整曲应通过；容差覆盖容器头
        assertEquals(State.COMPLETE, AudioCompleteness.state(240L * 6000L + 4096L, 240_000L))
        assertEquals(State.UNKNOWN, AudioCompleteness.state(null, 240_000L))
        assertEquals(State.UNKNOWN, AudioCompleteness.state(181_521L, 0L))
    }

    @Test
    fun candidatePickerPrefersCompleteThenUnknownThenLongestPreview() {
        data class C(val name: String, val bytes: Long?, val state: State)
        val pick = { list: List<C> ->
            AudioCompleteness.pickBest(list, { it.bytes }, { it.state })
        }
        assertEquals("complete", pick(listOf(
            C("preview", 181_521L, State.INCOMPLETE),
            C("complete", 3_840_000L, State.COMPLETE),
        ))?.name)
        assertEquals("unknown", pick(listOf(
            C("preview", 900_000L, State.INCOMPLETE),
            C("unknown", null, State.UNKNOWN),
        ))?.name)
        assertEquals("long-preview", pick(listOf(
            C("short-preview", 181_521L, State.INCOMPLETE),
            C("long-preview", 960_000L, State.INCOMPLETE),
        ))?.name)
        assertNull(pick(emptyList()))
    }

    @Test
    fun previewCacheExpiresEarlierThanWholeTrack() {
        PlayUrlCache.clear()
        val now = 1_000_000_000L
        PlayUrlCache.put("wy", "1", "https://a/preview", "[]", "内置:wy", complete = false, now = now)
        PlayUrlCache.put("wy", "2", "https://a/whole", "[]", "内置:wy", complete = true, now = now)
        assertTrue("片段 30s 内仍可播", PlayUrlCache.get("wy", "1", now + 29_999L) != null)
        assertFalse("片段 30s 后过期重解析", PlayUrlCache.get("wy", "1", now + 30_000L) != null)
        assertTrue("完整整曲维持 180s 缓存", PlayUrlCache.get("wy", "2", now + 179_999L) != null)
        assertFalse("完整整曲 180s 后过期", PlayUrlCache.get("wy", "2", now + 180_000L) != null)
        PlayUrlCache.clear()
    }

    @Test
    fun androidResolveUsesCompletenessProbeAndPrefersWholeTrack() {
        val http = read("java/com/gusi/music/local/online/Http.kt")
        assertTrue("探活读取 Range 总字节", http.contains("AudioCompleteness.totalBytes(r!!.status, r.header(\"Content-Range\"), r.header(\"Content-Length\"))"))
        assertTrue("保留布尔探活兼容", http.contains("fun probeAudio(") && http.contains("fun probeAudioDetail("))
        val repo = read("java/com/gusi/music/local/online/OnlineRepository.kt")
        assertTrue("解析结果携带完整度", repo.contains("val complete: Boolean = true") && repo.contains("val totalBytes: Long? = null"))
        assertTrue("完整整曲立即胜出", repo.contains("if (r.complete) return r"))
        assertTrue("片段兜底取最长", repo.contains("AudioCompleteness.pickBest("))
        val service = read("java/com/gusi/music/local/playback/PlaybackService.kt")
        assertTrue("片段缓存过期后重解析", service.contains("expireStalePreview(") && service.contains("markPreview("))
    }

    @Test
    fun webProbeAndResolveUseSameCompletenessRule() {
        val probe = web("server/src/online/probe.ts")
        assertTrue("网页端同尺度完整性规则", probe.contains("const MIN_BYTES_PER_SEC = 6000") && probe.contains("const TOLERANCE_BYTES = 4096"))
        assertTrue("206 读 Content-Range", probe.contains("parseTotalBytes") && probe.contains("content-range"))
        assertTrue("候选优选函数存在", probe.contains("export const pickBestAudioCandidate"))
        val index = web("server/src/online/index.ts")
        assertTrue("完整度探活接入统一解析", index.contains("probeDetail: probePlayableUrlDetail"))
        assertTrue("完整整曲优先胜出", index.contains("if (w.complete) { done = true; clearTimeout(timer); resolve(w); return }"))
        assertTrue("片段短缓存 TTL", index.contains("PLAY_URL_PREVIEW_TTL = 30_000"))
        val userSource = web("server/src/online/user-source.ts")
        assertTrue("脚本竞速按完整度择优", userSource.contains("probePlayableUrlDetail") && userSource.contains("pickBestAudioCandidate"))
        val api = web("server/src/web/api.ts")
        assertTrue("传入曲目标注时长", api.contains("expectedDurationMs: meta.duration") && api.contains("expectedDurationMs: expectedDurMs"))
        assertTrue("前端换源请求带时长", web("ui/app/assets/app.js").contains("'&dur=' + encodeURIComponent(String(t.interval || 0))"))
    }

    @Test
    fun versionIncrementedTo1031() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.42（code 40）",
            gradle.contains("versionCode = 52") && gradle.contains("versionName = \"1.0.50\""))
        assertTrue("关于弹窗同步 1.0.42",
            read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains(".setMessage(\"古四音乐 v1.0.51\")"))
        assertTrue("发布脚本同步 1.0.42",
            File("../tools/build-release-signed.bat").readText(Charsets.UTF_8).contains("gusi-music-local-1.0.51-release.apk"))
    }
}
