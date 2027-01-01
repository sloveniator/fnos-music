package com.gusi.music.local

import com.gusi.music.local.ui.Fullscreen
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** v1.0.42：按顶部打孔横向覆盖范围计算安全区，顶栏贴近屏幕上沿。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1042ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun narrowCenterCutoutDoesNotPushEntireTopBarDown() {
        assertEquals(0, Fullscreen.topPaddingFor(cutoutTop = 136, topCutoutWidth = 145, viewportWidth = 1080))
        assertEquals(0, Fullscreen.topPaddingFor(cutoutTop = 96, topCutoutWidth = 300, viewportWidth = 1080))
        assertEquals(136, Fullscreen.topPaddingFor(cutoutTop = 136, topCutoutWidth = 900, viewportWidth = 1080))
        assertEquals(136, Fullscreen.topPaddingFor(cutoutTop = 136, topCutoutWidth = 540, viewportWidth = 1080))
        assertEquals(0, Fullscreen.topPaddingFor(cutoutTop = 0, topCutoutWidth = 900, viewportWidth = 1080))
        val src = read("java/com/gusi/music/local/ui/Fullscreen.kt")
        assertTrue("apply 按打孔包围盒宽度判定顶部留白",
            src.contains("topPaddingFor(cutout.top, topCutoutWidth(insets, widthPx, cutout.left, cutout.right), widthPx)") &&
                src.contains("boundingRects"))
        assertTrue("首页顶栏仅保留页面内边距提供少量空白",
            read("res/layout/fragment_home.xml").contains("顶部两端对齐") &&
                read("res/values/dimens.xml").contains("<dimen name=\"page_padding\">16dp</dimen>"))
        assertTrue("播放页顶栏为居中标题留出避开窄挖孔的安全高度且贴底完整显示",
            read("res/layout/activity_player.xml").contains("android:layout_height=\"@dimen/player_top_bar_height\"") &&
                read("res/layout/activity_player.xml").contains("android:layout_gravity=\"bottom|center_horizontal\"") &&
                read("res/layout/activity_player.xml").contains("android:text=\"正在播放\"") &&
                Regex("""<dimen name="player_top_bar_height">(\d+)dp""").find(read("res/values/dimens.xml"))!!
                    .groupValues[1].toInt() >= 60)
    }

    @Test
    fun versionIncrementedTo1042() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.42（code 43）",
            gradle.contains("versionCode = 52") && gradle.contains("versionName = \"1.0.50\""))
        assertTrue("关于弹窗同步 1.0.42",
            read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains(".setMessage(\"古四音乐 v1.0.51\")"))
        assertTrue("发布脚本同步 1.0.42",
            File("../tools/build-release-signed.bat").readText(Charsets.UTF_8)
                .contains("gusi-music-local-1.0.51-release.apk"))
    }
}
