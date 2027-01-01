package com.gusi.music.local

import com.gusi.music.local.library.Downloader
import com.gusi.music.local.ui.AudioFxActivity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** v1.0.24：顶栏收敛、队列关闭触控根因修复、科技感音效面板与在线下载链路契约。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1024ContractTest {

    @Test
    fun playerHeaderOnlyHasEqAndDownloadNotBack() {
        val portrait = File("src/main/res/layout/activity_player.xml").readText(Charsets.UTF_8)
        val land = File("src/main/res/layout-land/activity_player.xml").readText(Charsets.UTF_8)
        val player = File("src/main/java/com/gusi/music/local/ui/PlayerActivity.kt").readText(Charsets.UTF_8)
        listOf(portrait, land).forEach { xml ->
            assertTrue("顶栏保留歌词切换与下载入口（音效进设置）", xml.contains("player_lyric_toggle") && xml.contains("player_download") && !xml.contains("player_eq"))
            assertFalse("顶栏不再有返回样式按钮", xml.contains("player_back"))
        }
        assertFalse("不再绑定 playerBack", player.contains("playerBack"))
        assertTrue("音效入口在设置页直达专属面板", File("src/main/java/com/gusi/music/local/ui/SettingsFragment.kt").readText(Charsets.UTF_8).contains("AudioFxActivity::class.java"))
        assertTrue("下载入口调用 Downloader", player.contains("Downloader.downloadAsync"))
    }

    @Test
    fun queueCloseButtonIsIsolatedFromScrollingList() {
        val xml = File("src/main/res/layout/dialog_play_queue.xml").readText(Charsets.UTF_8)
        val player = File("src/main/java/com/gusi/music/local/ui/PlayerActivity.kt").readText(Charsets.UTF_8)
        assertTrue("列表高度由 weight 约束在独立容器，不能越界覆盖按钮",
            Regex("""<androidx\.recyclerview\.widget\.RecyclerView[^>]*android:layout_height="0dp"[^>]*android:layout_weight="1"""")
                .containsMatchIn(xml))
        assertTrue("关闭按钮拥有独立 48dp 触发区和显式 dismiss",
            xml.contains("android:id=\"@+id/queue_close\"") &&
                xml.contains("android:layout_height=\"48dp\"") &&
                player.contains("view.findViewById<View>(R.id.queue_close).setOnClickListener { dismiss() }"))
        assertFalse("不再使用 AlertDialog.setItems（其末项越界抢占关闭点击）",
            player.contains("setItems(") || player.contains(".setNegativeButton(\"关闭\", null)"))
        assertTrue("点击遮罩可关闭且窗口限高",
            player.contains("setCanceledOnTouchOutside(true)") &&
                player.contains("height = (resources.displayMetrics.heightPixels * 0.72f).toInt()"))
    }

    @Test
    fun audioFxPanelHasTechVisualizationAndIsRegistered() {
        val layout = File("src/main/res/layout/activity_audio_fx.xml").readText(Charsets.UTF_8)
        val kt = File("src/main/java/com/gusi/music/local/ui/AudioFxActivity.kt").readText(Charsets.UTF_8)
        val viz = File("src/main/java/com/gusi/music/local/ui/FxVisualizer.kt").readText(Charsets.UTF_8)
        val manifest = File("src/main/AndroidManifest.xml").readText(Charsets.UTF_8)
        assertTrue("面板含 12 段频谱可视化、状态徽标、一键模式卡片与底部操作",
            layout.contains("com.gusi.music.local.ui.FxVisualizer") &&
                layout.contains("fx_status") && layout.contains("fx_modes") &&
                layout.contains("fx_spatial_note") && layout.contains("fx_reset") && layout.contains("fx_done"))
        assertFalse("不再保留逐项 DIY 的滑杆与混响矩阵",
            layout.contains("fx_bands") || layout.contains("fx_spatial\"") || layout.contains("fx_reverb"))
        assertTrue("可视化绘制网格、增益柱与发光曲线",
            viz.contains("drawLine") && viz.contains("drawRoundRect") && viz.contains("drawCircle") &&
                viz.contains("setShadowLayer") && viz.contains("AudioFx.BAND_COUNT"))
        assertTrue("固定模式实时生效并持久化", kt.contains("AudioFx.apply(cfg)") &&
            kt.contains("AudioFx.MODES") && kt.contains("modeCard("))
        val fx = File("src/main/java/com/gusi/music/local/playback/AudioFx.kt").readText(Charsets.UTF_8)
        assertTrue("12 段 EQ 与限幅打包进固定模式，兼容可视化 0.1 dB 单位",
            fx.contains("BAND_COUNT = 12") && fx.contains("gainsTenths") &&
                fx.contains("setGain(m.gainsDb[i])") && fx.contains("getLimiterByChannelIndex(ch)") &&
                fx.contains("resampleGains("))
        assertTrue("AudioFxActivity 已注册", manifest.contains("android:name=\".ui.AudioFxActivity\""))
    }

    @Test
    fun downloaderPureLogicAndLocalRegistration() {
        assertEquals("我的爱 - F.I.R. (12)", Downloader.safeFileName("我的爱", "F.I.R.", 12))
        assertEquals("bad_name___ (3)", Downloader.safeFileName("bad/name:*?", "", 3))
        assertEquals("mp3", Downloader.extension("audio/mpeg", "https://cdn.example/a"))
        assertEquals("m4a", Downloader.extension("audio/mp4", "https://cdn.example/a.m4a"))
        assertEquals("flac", Downloader.extension("application/octet-stream", "https://cdn.example/a.flac"))
        assertEquals(null, Downloader.extension("text/html", "https://cdn.example/error"))
        val kt = File("src/main/java/com/gusi/music/local/library/Downloader.kt").readText(Charsets.UTF_8)
        val ui = File("src/main/java/com/gusi/music/local/ui/Ui.kt").readText(Charsets.UTF_8)
        assertTrue("下载复用在线直链解析并带请求头落盘",
            kt.contains("OnlineRepository.resolve(db, song)") &&
                kt.contains("parseHeaders(headers)") && kt.contains("DOWNLOAD_FOLDER") &&
                kt.contains("Scanner.usableExternalDir(context)"))
        assertTrue("下载歌词旁挂并入库为本地曲目，通知 MediaScanner",
            kt.contains("ensureSidecar(existing, lyricText)") &&
                kt.contains("Track.SOURCE_IMPORTED") && kt.contains("db.upsertTracks") &&
                kt.contains("MediaScannerConnection.scanFile"))
        assertTrue("曲目菜单提供下载入口", ui.contains("menu.menu.add(\"下载到本地\")"))
    }

    @Test
    fun versionIs1024() {
        assertTrue("版本号不低于 1.0.42（code 40）",
            File("build.gradle.kts").readText(Charsets.UTF_8).let {
                it.contains("versionCode = 50") && it.contains("versionName = \"1.0.49\"")
            })
        assertTrue("关于弹窗同步 1.0.42",
            File("src/main/java/com/gusi/music/local/ui/SettingsFragment.kt").readText(Charsets.UTF_8)
                .contains(".setMessage(\"古四音乐 v1.0.49\")"))
    }

    @Test
    @Config(qualifiers = "land")
    fun audioFxActivityInflatesInLandscape() {
        val activity = Robolectric.buildActivity(AudioFxActivity::class.java).setup().get()
        assertNotNull(activity.findViewById<android.view.View>(R.id.fx_visualizer))
        assertNotNull(activity.findViewById<android.view.View>(R.id.fx_done))
        assertNotNull(activity.findViewById<android.view.View>(R.id.fx_close))
    }
}
