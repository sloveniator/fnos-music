package com.gusi.music.local

import android.view.View
import com.gusi.music.local.ui.Fullscreen
import com.gusi.music.local.ui.MainActivity
import com.gusi.music.local.ui.PlayerActivity
import com.gusi.music.local.ui.Responsive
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

/** 手机 / 平板 / 折叠屏 / 分屏 / 异形屏适配契约与启动回归。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ScreenAdaptationTest {

    @Test
    fun horizontalSafePaddingCentersWideScreensAndAvoidsSideCutout() {
        // 手机满宽：仅让开左侧横屏刘海
        val phone = Fullscreen.horizontalPadding(1080, 9999, 90, 0)
        assertEquals(90, phone.left)
        assertEquals(0, phone.right)
        // 10 英寸平板（1600px 宽，内容上限 860dp*2=1720px 时仍满宽；缩为 1000px 时居中）
        val tablet = Fullscreen.horizontalPadding(2400, 1720, 0, 0)
        assertEquals(340, tablet.left)
        assertEquals(340, tablet.right)
        // 平板 + 右侧挖孔：安全区与居中取较大值
        val tabletCutout = Fullscreen.horizontalPadding(2400, 1720, 0, 420)
        assertEquals(340, tabletCutout.left)
        assertEquals(420, tabletCutout.right)
        // 底部手势 / 输入法 / 底刘海取最大
        assertEquals(720, Fullscreen.bottomPaddingFor(48, 720, 24))
        assertEquals(48, Fullscreen.bottomPaddingFor(48, 0, 24))
    }

    @Test
    fun responsiveColumnsScaleWithWindowWidth() {
        assertEquals(1, Responsive.columnsFor(360, 360))
        assertEquals(1, Responsive.columnsFor(412, 900)) // 大屏手机折叠前，窗口窄
        assertEquals(2, Responsive.columnsFor(600, 600))
        assertEquals(2, Responsive.columnsFor(720, 720))
        assertEquals(3, Responsive.columnsFor(840, 840))
        assertEquals(3, Responsive.columnsFor(960, 960))
    }

    @Test
    fun resourcesAndManifestSupportFoldableTabletAndCutout() {
        val manifest = File("src/main/AndroidManifest.xml").readText()
        assertFalse("不得拦截屏幕尺寸变化，否则折叠/旋转不刷新限定符资源",
            manifest.contains("configChanges="))
        assertTrue(manifest.contains("android:resizeableActivity=\"true\""))
        assertTrue(File("src/main/res/values-v27/themes.xml").readText()
            .contains("android:windowLayoutInDisplayCutoutMode\">shortEdges"))
        listOf("values/dimens.xml", "values-sw600dp/dimens.xml", "values-sw720dp/dimens.xml",
            "values-land/dimens.xml", "values-sw600dp-land/dimens.xml").forEach {
            assertTrue("缺少尺寸限定符资源 $it", File("src/main/res/$it").exists())
        }
        val maxWidth = Regex("content_max_width\">([0-9]+)dp").findAll(
            listOf("values", "values-sw600dp", "values-sw720dp", "values-land", "values-sw600dp-land")
                .joinToString(" ") { File("src/main/res/$it/dimens.xml").readText() }
        ).map { it.groupValues[1].toInt() }.toList()
        assertEquals(9999, maxWidth[0])
        assertEquals(720, maxWidth[1])
        assertEquals(860, maxWidth[2])
        assertTrue("横屏平板允许更宽双栏", maxWidth[4] > maxWidth[1])
        val landPlayer = File("src/main/res/layout-land/activity_player.xml").readText()
        listOf("player_lyric_toggle", "player_download", "player_queue", "player_disc", "player_title", "player_sub",
            "player_lyrics", "player_lyrics_empty", "player_cur", "player_seek", "player_dur",
            "player_mode", "player_prev", "player_play", "player_next", "player_fav").forEach { id ->
            assertTrue("横屏播放器缺少 $id", landPlayer.contains("@+id/$id"))
        }
        assertTrue("横屏播放器应为左右双栏", landPlayer.contains("android:orientation=\"horizontal\""))
    }

    @Test
    @Config(qualifiers = "land")
    fun landscapePhonePlayerInflatesWithoutCrash() {
        val activity = Robolectric.buildActivity(PlayerActivity::class.java).setup().get()
        assertNotNull(activity.findViewById<View>(R.id.player_lyrics))
        assertNotNull(activity.findViewById<View>(R.id.player_play))
    }

    @Test
    @Config(qualifiers = "sw600dp-land")
    fun tabletLandscapeMainAndPlayerInflateWithoutCrash() {
        val main = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        listOf("songs", "online", "fm", "settings", "home").forEach { main.showTab(it) }
        assertNotNull(main.findViewById<View>(R.id.bottom_nav))
        val player = Robolectric.buildActivity(PlayerActivity::class.java).setup().get()
        assertNotNull(player.findViewById<View>(R.id.player_disc))
    }
}
