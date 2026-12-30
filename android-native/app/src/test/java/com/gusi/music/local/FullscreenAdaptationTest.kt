package com.gusi.music.local

import android.view.View
import com.gusi.music.local.ui.Fullscreen
import com.gusi.music.local.ui.MainActivity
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

/** 横屏 / 竖屏 / 车机 / 平板 / 折叠屏 / 异形屏多形态适配回归。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class FullscreenAdaptationTest {

    @Test
    fun safeHorizontalAvoidsBothSystemBarsAndCutout() {
        val leftBar = Fullscreen.safeHorizontal(90, 0, 0, 30)
        assertEquals(90, leftBar.left)
        assertEquals(30, leftBar.right)
        val cutoutWins = Fullscreen.safeHorizontal(40, 120, 0, 24)
        assertEquals(120, cutoutWins.left)
        assertEquals(24, cutoutWins.right)
        val barsWins = Fullscreen.safeHorizontal(100, 60, 80, 20)
        assertEquals(100, barsWins.left)
        assertEquals(80, barsWins.right)
        assertEquals(0, Fullscreen.safeHorizontal(-1, -2, -3, -4).left)
    }

    @Test
    fun allScreenQualifiersDefineCompleteDimensionTokens() {
        val qualifiers = listOf(
            "values", "values-land", "values-w600dp", "values-w600dp-land",
            "values-w600dp-h480dp-land", "values-h480dp-land", "values-sw600dp",
            "values-sw600dp-land", "values-sw600dp-h480dp-land", "values-sw720dp",
            "values-sw720dp-land",
        )
        val tokens = listOf(
            "content_max_width", "page_padding", "header_height", "row_height", "card_height",
            "cover_thumb", "nav_icon", "nav_label", "nav_min_touch", "mini_player_height",
            "player_cover", "player_control", "player_control_big", "player_control_main",
            "entry_icon", "entry_icon_padding", "header_button", "header_button_padding",
            "card_cover", "collection_width", "collection_height", "mini_control",
            "mini_progress_height", "player_header_button", "text_page", "text_section",
            "text_row", "text_sub",
        )
        qualifiers.forEach { q ->
            val path = File("src/main/res/$q/dimens.xml")
            assertTrue("缺少尺寸资源 $path", path.exists())
            val text = path.readText()
            tokens.forEach { token ->
                assertTrue("$q 缺少尺寸令牌 $token", text.contains("dimen name=\"$token\""))
            }
        }
        // 除手机竖屏默认无限宽外，所有横屏 / 宽屏档位均有限宽，避免列表项被拉伸
        qualifiers.filter { it != "values" }.forEach { q ->
            val text = File("src/main/res/$q/dimens.xml").readText()
            val max = Regex("content_max_width\">([0-9]+)dp").find(text)!!.groupValues[1].toInt()
            assertTrue("$q 未限制内容最大宽度", max in 720..1600)
        }
        val fullscreen = File("src/main/java/com/gusi/music/local/ui/Fullscreen.kt").readText()
        assertTrue("水平安全区须纳入 systemBars 左右值",
            fullscreen.contains("fun safeHorizontal(") &&
                fullscreen.contains("safeHorizontal(bars.left, cutout.left, bars.right, cutout.right)"))
    }

    @Test
    fun layoutsUseElasticHeightsAndResourceDrivenTouchTargets() {
        val res = File("src/main/res")
        val landPlayer = File(res, "layout-land/activity_player.xml").readText()
        assertTrue("横屏播放器须有滚动兜底，防止矮屏控制区被裁切",
            landPlayer.contains("androidx.core.widget.NestedScrollView") &&
                landPlayer.contains("android:fillViewport=\"true\""))

        listOf("layout/item_song.xml", "layout/item_card.xml").forEach { path ->
            val text = File(res, path).readText()
            assertFalse("$path 不得使用固定行高", Regex("android:layout_height=\"@dimen/(row|card)_height\"").containsMatchIn(text))
            assertTrue("$path 须用 minHeight 吸收系统大字缩放", text.contains("android:minHeight=\"@dimen/"))
        }
        val card = File(res, "layout/item_card.xml").readText()
        assertTrue("卡片封面尺寸随屏幕档位变化", card.contains("@dimen/card_cover"))

        val collection = File(res, "layout/item_collection.xml").readText()
        assertTrue("歌单卡片尺寸资源化且封面由 SquareImageView 保证 1:1 正方形",
            collection.contains("layout_width=\"@dimen/collection_width\"") &&
                collection.contains("com.gusi.music.local.ui.SquareImageView") &&
                collection.contains("android:layout_width=\"match_parent\"") &&
                collection.contains("android:layout_height=\"wrap_content\"") &&
                !collection.contains("collection_height"))

        val home = File(res, "layout/fragment_home.xml").readText()
        assertTrue("首页快捷入口与顶栏按钮尺寸资源化",
            home.contains("@dimen/entry_icon") && home.contains("@dimen/entry_icon_padding") &&
                home.contains("@dimen/header_button") && home.contains("@dimen/header_button_padding"))

        val main = File(res, "layout/activity_main.xml").readText()
        assertTrue("底栏触控高度按屏幕档位保障", main.contains("android:minHeight=\"@dimen/nav_min_touch\""))

        val mini = File(res, "layout/view_mini_player.xml").readText()
        assertTrue("迷你条按钮与进度条尺寸资源化",
            mini.contains("@dimen/mini_control") && mini.contains("@dimen/mini_progress_height"))

        val settings = File("src/main/java/com/gusi/music/local/ui/SettingsFragment.kt").readText()
        assertTrue("设置页字号改读尺寸资源", settings.contains("textSp(R.dimen.text_row)") &&
            settings.contains("textSp(R.dimen.text_section)"))
        val infoRow = settings.substringAfter("private fun infoRow(").substringBefore("private fun buildUi()")
        val labelPart = infoRow.substringBefore("text = value")
        val valuePart = infoRow.substringAfter("text = value")
        assertTrue("信息行标签不被数值挤成竖排，大字体下仍完整可读",
            labelPart.contains("maxLines = 1") && !labelPart.contains(", 1f)") &&
                valuePart.contains("maxLines = 2") && valuePart.contains(", 1f)"))
    }

    @Test
    @Config(qualifiers = "w600dp-h480dp-land")
    fun foldableWideShortLandscapeInflatesWithoutCrash() {
        val main = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        listOf("home", "online", "fm", "playlists", "songs", "settings").forEach { main.showTab(it) }
        assertNotNull(main.findViewById<View>(R.id.bottom_nav))
    }

    @Test
    @Config(qualifiers = "sw600dp-h480dp-land")
    fun tabletShortLandscapeInflatesWithoutCrash() {
        val main = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        listOf("home", "settings", "playlists").forEach { main.showTab(it) }
        assertNotNull(main.findViewById<View>(R.id.bottom_nav))
    }
}
