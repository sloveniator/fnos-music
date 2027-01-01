package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** v1.0.36：全屏封面清晰度与缓存、播放器按钮语义对比度、搜索图标统一与榜单按平台区分契约。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1029ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun playerCoverRequestsDisplayPixelsWithPreviewAndByteCache() {
        val activity = read("java/com/gusi/music/local/ui/PlayerActivity.kt")
        assertTrue("全屏封面按显示像素请求而非固定 400",
            activity.contains("resources.getDimensionPixelSize(R.dimen.player_disc)"))
        assertFalse("不得残留 400px 低清请求", activity.contains("CoverLoader.bind(b.playerDisc, it, 400)"))
        val loader = read("java/com/gusi/music/local/util/CoverLoader.kt")
        assertTrue("按字节预算缓存大图", loader.contains("LruCache<String, Bitmap>(8 * 1024 * 1024)"))
        assertTrue("URL 原始字节复用", loader.contains("rawUrlBytes") && loader.contains("rawUrlBytes.get(url)"))
        assertTrue("同曲低清预览即时显示", loader.contains("internal fun preview(track: Track, size: Int)"))
        assertTrue("bind 使用低清预览", loader.contains("preview(track, size) ?:"))
        assertTrue("内嵌封面按目标尺寸解码", loader.contains("readEmbedded(context, track.effectiveUri, size)"))
        assertFalse("内嵌封面不得硬编码 240px 上限", loader.contains("bounds.outHeight / 240"))
        assertTrue("解码目标上限保护", loader.contains("size.coerceIn(64, 960)"))
    }

    @Test
    fun playerControlsUseSemanticTintAndNoCenterDot() {
        for (path in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = read(path)
            assertFalse("$path 不得叠加中心静态圆点", xml.contains("bg_vinyl_hole") || xml.contains("@+id/player_hole"))
            val ids = listOf("player_lyric_toggle", "player_download", "player_queue", "player_mode",
                "player_prev", "player_play", "player_next", "player_fav")
            for (id in ids) {
                val start = xml.indexOf("@+id/$id")
                assertTrue("$path 缺少 $id", start >= 0)
                val tag = xml.substring(start, xml.indexOf("/>", start))
                assertTrue("$path 的 $id 必须显式语义着色", tag.contains("android:tint=\"@color/"))
            }
            val play = xml.substring(xml.indexOf("@+id/player_play"), xml.indexOf("/>", xml.indexOf("@+id/player_play")))
            assertTrue("$path 主播放键图标与圆底使用 on_accent 对比令牌", play.contains("android:tint=\"@color/on_accent\""))
        }
        val mini = read("res/layout/view_mini_player.xml")
        for (id in listOf("mini_fav", "mini_play", "mini_next")) {
            val tag = mini.substring(mini.indexOf("@+id/$id"), mini.indexOf("/>", mini.indexOf("@+id/$id")))
            assertTrue("迷你播放器 $id 必须着色", tag.contains("android:tint=\"@color/text_main\""))
        }
        // 通知栏图标仍保持白色，避免深色通知底上变黑
        for (name in listOf("ic_notif_play.xml", "ic_notif_pause.xml", "ic_notif_prev.xml", "ic_notif_next.xml")) {
            assertTrue("通知图标 $name 保持白色", read("res/drawable/$name").contains("#FFFFFFFF"))
        }
    }

    @Test
    fun homeSearchMatchesSettingsIconStyle() {
        val home = read("res/layout/fragment_home.xml")
        val top = home.substring(home.indexOf("顶部两端对齐"), home.indexOf("4 个入口卡片"))
        fun buttonBlock(id: String): String {
            val start = top.indexOf("@+id/$id")
            assertTrue("缺少按钮 $id", start >= 0)
            return top.substring(start, top.indexOf("/>", start))
        }
        val settings = buttonBlock("home_settings")
        val search = buttonBlock("home_search")
        val account = buttonBlock("home_account")
        assertTrue("搜索使用自定义细描边放大镜", search.contains("android:src=\"@drawable/ic_home_search\""))
        assertFalse("不得使用系统粗放大镜", search.contains("ic_menu_search"))
        assertTrue("设置使用设置图标", settings.contains("android:src=\"@drawable/ic_nav_settings\""))
        assertTrue("登录使用账号图标", account.contains("android:src=\"@drawable/ic_set_account\""))
        for ((name, block) in listOf("搜索" to search, "设置" to settings, "登录" to account)) {
            assertTrue("$name 同圆形底", block.contains("android:background=\"@drawable/bg_setting_icon\""))
            assertTrue("$name 同着色与内边距",
                block.contains("android:tint=\"@color/text_main\"") &&
                    block.contains("android:padding=\"@dimen/header_button_padding\""))
        }
        val vector = read("res/drawable/ic_home_search.xml")
        assertTrue("放大镜与设置图标同 24dp viewport", vector.contains("viewportWidth=\"24\""))
        assertTrue("放大镜细描边", vector.contains("android:strokeWidth=\"1.9\""))
    }

    @Test
    fun boardsAreGroupedAndDifferentiatedByPlatform() {
        val repo = read("java/com/gusi/music/local/online/OnlineRepository.kt")
        assertTrue("按平台返回榜单分组", repo.contains("fun boardsByPlatform(db: Database, source: String): BoardGroup?"))
        assertTrue("网易云官方榜分组", repo.contains("\"官方热榜\"") && repo.contains("\"语种与风格\"") && repo.contains("\"海外与国际\""))
        assertTrue("榜单附更新节奏说明", repo.contains("每小时更新") && repo.contains("每周更新"))
        assertTrue("非官方榜平台提供真实公开热歌入口", repo.contains("fun platformHotSongs") && repo.contains("HOT_SEARCH_QUERIES"))
        assertTrue("非官方榜明确标注非官方", repo.contains("非官方榜单"))
        val xml = read("res/layout/fragment_online.xml")
        assertTrue("排行榜平台筛选栏", xml.contains("@+id/online_board_sources"))
        assertTrue("排行榜能力说明", xml.contains("@+id/online_board_note"))
        val ui = read("java/com/gusi/music/local/ui/OnlineFragment.kt")
        assertTrue("UI 按平台 chip 切换", ui.contains("boardSource = def.id"))
        assertTrue("官方榜与非官方热歌分流", ui.contains("if (item.kind == \"official\") showBoard") && ui.contains("else showPlatformHot"))
        assertFalse("不得把所有行写死为网易云官方榜单", ui.contains("text = \"网易云音乐官方榜单\""))
    }

    @Test
    fun versionIncrementedTo1029() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.42（code 40）",
            gradle.contains("versionCode = 54") && gradle.contains("versionName = \"1.0.50\""))
        assertTrue("关于弹窗同步 1.0.42",
            read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains(".setMessage(\"古四音乐 v1.0.51\")"))
        assertTrue("发布脚本同步 1.0.42",
            File("../tools/build-release-signed.bat").readText(Charsets.UTF_8).contains("gusi-music-local-1.0.51-release.apk"))
    }
}
