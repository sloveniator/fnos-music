package com.gusi.music.local

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import com.gusi.music.local.playback.AudioFx
import java.io.File

/** v1.0.39：首次登录引导、播放页弹性排版与四模式图标、12 段固定 DSP、Web 版 Docker 交付契约。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1039ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)
    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    @Test
    fun firstLaunchLoginPromptAndSimpleLoginScreen() {
        val main = read("java/com/gusi/music/local/ui/MainActivity.kt")
        assertTrue("首次打开检查活跃账号并弹登录提醒", main.contains("maybePromptFirstLogin()") &&
            main.contains("App.db.activeAccount() != null") &&
            main.contains("R.layout.dialog_first_login") &&
            main.contains("startActivity(Intent(this, QuickLoginActivity::class.java))"))
        assertTrue("写入已提示标记避免反复打扰", main.contains("first_login_prompt_done") &&
            main.contains("setCancelable(false)"))
        assertTrue("提醒弹窗使用主题语义色卡片", read("res/layout/dialog_first_login.xml")
            .contains("@drawable/bg_card") && read("res/layout/dialog_first_login.xml")
            .contains("@+id/first_login_go"))
        val manifest = read("AndroidManifest.xml")
        assertTrue("简洁登录 Activity 已注册", manifest.contains("android:name=\".ui.QuickLoginActivity\""))
        val layout = read("res/layout/activity_quick_login.xml")
        assertTrue("简洁登录仅用户名、密码与登录/注册动作",
            layout.contains("@+id/quick_username") && layout.contains("@+id/quick_password") &&
                layout.contains("@+id/quick_login") && layout.contains("@+id/quick_register") &&
                layout.contains("@+id/quick_skip"))
        assertFalse("不混入标签权重/DB 路径等高级信息",
            layout.contains("account_tag_weights") || layout.contains("getDatabasePath"))
        val quick = read("java/com/gusi/music/local/ui/QuickLoginActivity.kt")
        assertTrue("复用本机注册/登录并联动个性化", quick.contains("registerAccount(") &&
            quick.contains("loginAccount(") && quick.contains("PlaybackManager.refreshPersonalization()"))
        assertTrue("首页右上登录直达简洁登录页", read("java/com/gusi/music/local/ui/HomeFragment.kt")
            .contains("QuickLoginActivity::class.java"))
    }

    @Test
    fun playerPortraitUsesFlexWeightsAndFourUnifiedModeIcons() {
        val portrait = read("res/layout/activity_player.xml")
        assertTrue("竖屏播放页弹性权重分配消除下沉",
            portrait.contains("android:layout_height=\"0dp\"") &&
                portrait.contains("android:layout_weight=\"3\"") &&
                portrait.contains("android:layout_weight=\"2\"") &&
                !portrait.contains("@dimen/player_lyrics_height"))
        assertTrue("顶栏与底部控制栏按 8px 基线定位",
            portrait.contains("android:paddingTop=\"@dimen/space_100\"") &&
                portrait.contains("android:layout_marginBottom=\"@dimen/space_100\""))
        val icons = listOf("ic_mode_sequential", "ic_mode_loop_all", "ic_mode_loop_one", "ic_mode_shuffle")
        icons.forEach { name ->
            val xml = read("res/drawable/$name.xml")
            assertTrue("$name 统一 24dp / 1.9 描边", xml.contains("viewportWidth=\"24\"") &&
                xml.contains("android:strokeWidth=\"1.9\"") && xml.contains("strokeLineCap=\"round\""))
        }
        assertFalse("播放页不再混用系统旋转图标", portrait.contains("ic_menu_rotate") &&
            read("res/layout-land/activity_player.xml").contains("ic_menu_rotate"))
        assertFalse("PlayerActivity 不再借用 FM / 歌单图标表示模式",
            read("java/com/gusi/music/local/ui/PlayerActivity.kt").contains("PlayMode.SHUFFLE -> R.drawable.ic_nav_fm"))
        assertTrue("四模式完整映射并接入弹簧反馈", icons.all {
            read("java/com/gusi/music/local/ui/PlayerActivity.kt").contains("R.drawable.$it")
        } && read("java/com/gusi/music/local/ui/PlayerActivity.kt").contains("Motion.springTap(b.playerMode)"))
        assertTrue("PlayMode 新增列表循环", File("src/main/java/com/gusi/music/local/model/Track.kt")
            .readText(Charsets.UTF_8).contains("LOOP_ALL(\"列表循环\")"))
    }

    @Test
    fun twelveBandFixedSoundModesAndPopFreeSwitching() {
        assertEquals(12, AudioFx.BAND_COUNT)
        assertEquals(12, AudioFx.bandFreqs().size)
        assertTrue("固定模式数量与 12 段曲线完整", AudioFx.MODES.size >= 8 &&
            AudioFx.MODES.all { it.gainsDb.size == 12 && it.gainsTenths.size == 12 })
        val fx = read("java/com/gusi/music/local/playback/AudioFx.kt")
        assertTrue("API 28+ 使用 DynamicsProcessing 12 段 EQ + 动态压缩 + 限幅",
            fx.contains("DynamicsProcessing.Config.Builder") &&
                fx.contains("getPreEqBandByChannelIndex") &&
                fx.contains("getMbcBandByChannelIndex") &&
                fx.contains("getLimiterByChannelIndex"))
        assertTrue("去掉手动 DIY 参数与旧 5 段硬编码",
            !fx.contains("PRESET_CUSTOM") && !fx.contains("IntArray(5)"))
        assertTrue("切歌采用禁用态准备 / 起播启用 / 释放前关闭",
            fx.contains("fun prepare(newSessionId: Int)") && fx.contains("fun activate()") &&
                fx.contains("fun suspend()"))
        val svc = read("java/com/gusi/music/local/playback/PlaybackService.kt")
        assertTrue("播放器 0 音量起播、淡入并延后启用效果",
            svc.contains("mp.setVolume(0f, 0f)") && svc.contains("AudioFx.prepare(mp.audioSessionId)") &&
                svc.contains("AudioFx.activate()") && svc.contains("fadeIn(mp, 180L)"))
        assertTrue("释放前先静音并 suspend 效果",
            svc.contains("AudioFx.suspend()") && svc.contains("player?.setVolume(0f, 0f)"))
        // 纯逻辑：把 12 段目标重采样到 5 段硬件 EQ 不越界、不丢相位语义
        val resampled = AudioFx.resampleGains(intArrayOf(60, 230, 910, 3600, 14000), AudioFx.mode("bass").gainsDb)
        assertEquals(5, resampled.size)
        assertEquals(5f, resampled[0], 0.01f)
        val panel = read("res/layout/activity_audio_fx.xml")
        assertTrue("面板只提供一键模式卡片与 12 段曲线", panel.contains("@+id/fx_modes") &&
            panel.contains("fx_visualizer") && !panel.contains("@+id/fx_bands"))
    }

    @Test
    fun dockerDeliveryReplacesFpkForSynology() {
        val dockerfile = root("Dockerfile")
        assertTrue("多阶段 Node 22 镜像编译 TS 并复制 Web 三入口",
            dockerfile.contains("FROM node:22-alpine AS builder") &&
                dockerfile.contains("npm run build") &&
                dockerfile.contains("COPY ui/app ./ui/app") &&
                dockerfile.contains("COPY ui/dist ./ui/dist") &&
                dockerfile.contains("COPY ui/share ./ui/share"))
        val entry = root("docker/entrypoint.sh")
        assertTrue("入口生成 GS_ACCESSIBLE_PATHS_FILE 授权快照",
            entry.contains("TRIM_DATA_ACCESSIBLE_PATHS=") && entry.contains("exec node ./index.js"))
        val compose = root("docker-compose.yml")
        assertTrue("群晖端口与目录挂载对齐",
            compose.contains("43000:43000") && compose.contains("/volume1/docker/music:/data") &&
                compose.contains("/volume5/music:/media:ro"))
        assertTrue("管理密码不入库", compose.contains("\${GS_ADMIN_PASSWORD:?") &&
            !compose.contains("GS_ADMIN_PASSWORD: \"gusi"))
        assertTrue("保留飞牛 FPK 打包器不动", File("../../packaging/build-fpk.js").exists())
        assertTrue("Docker 部署说明存在", root("docker/README.md").contains("群晖 DSM"))
    }

    @Test
    fun versionIncrementedTo1039() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.42（code 40）",
            gradle.contains("versionCode = 54") && gradle.contains("versionName = \"1.0.50\""))
        assertTrue("关于弹窗同步 1.0.42",
            read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains(".setMessage(\"古四音乐 v1.0.51\")"))
        assertTrue("发布脚本同步 1.0.42",
            File("../tools/build-release-signed.bat").readText(Charsets.UTF_8)
                .contains("gusi-music-local-1.0.51-release.apk"))
    }
}
