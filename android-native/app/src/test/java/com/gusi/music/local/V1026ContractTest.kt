package com.gusi.music.local

import android.view.View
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

/** v1.0.26：在线歌单正方形封面、圆形封面掩膜、在线歌单批量操作、长按菜单与细三点图标契约。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1026ContractTest {

    private fun item(path: String): String = File("src/$path").readText(Charsets.UTF_8)

    @Test
    fun onlinePlaylistCoverIsSquareWithoutHardcodedHeight() {
        val xml = item("main/res/layout/item_collection.xml")
        assertTrue("歌单封面使用宽高等比 SquareImageView",
            xml.contains("com.gusi.music.local.ui.SquareImageView") &&
                xml.contains("android:layout_width=\"match_parent\"") &&
                xml.contains("android:layout_height=\"wrap_content\""))
        assertTrue("封面为方形且不依赖轮廓裁剪",
            !xml.contains("clipToOutline") && !xml.contains("@dimen/collection_height"))
        val adapter = item("main/java/com/gusi/music/local/ui/CollectionCardAdapter.kt")
        assertTrue("不再硬编码 150dp 高度覆盖",
            !adapter.contains("150 *") && !adapter.contains("layoutParams.height"))
        assertTrue("正方形封面使用圆角方形位图绑定",
            adapter.contains("CoverLoader.bindSquareUrl"))
        val square = item("main/java/com/gusi/music/local/ui/SquareImageView.kt")
        assertTrue("SquareImageView 测量高度等于宽度",
            square.contains("setMeasuredDimension(measuredWidth, measuredWidth)"))
    }

    @Test
    fun coverShapesUseAntiAliasedPngMasksNotOctagonCanvas() {
        val cl = item("main/java/com/gusi/music/local/util/CoverLoader.kt")
        assertTrue("使用离线抗锯齿掩膜 PNG + DST_IN 生成真圆/圆角方形",
            cl.contains("R.drawable.circle_mask") && cl.contains("R.drawable.rounded_mask") &&
                cl.contains("PorterDuffXfermode(PorterDuff.Mode.DST_IN)"))
        assertFalse("不再使用软件 Canvas 椭圆路径绘制掩膜",
            cl.contains("drawOval") || cl.contains("drawCircle"))
        assertTrue("圆形与圆角方形掩膜资源存在",
            File("src/main/res/drawable-nodpi/circle_mask.png").isFile &&
                File("src/main/res/drawable-nodpi/rounded_mask.png").isFile)
        listOf("item_song.xml", "item_card.xml", "activity_player.xml",
            "view_mini_player.xml", "fragment_playlists.xml", "../layout-land/activity_player.xml")
            .forEach { name ->
                val xml = item("main/res/layout/$name")
                assertFalse("$name 不得依赖椭圆 outline 裁剪满幅位图", xml.contains("clipToOutline"))
            }
        assertTrue("圆形背景资源仍为 oval",
            item("main/res/drawable/bg_cover_circle.xml").contains("android:shape=\"oval\""))
        assertTrue("歌曲行封面使用圆形背景",
            item("main/res/layout/item_song.xml").contains("@drawable/bg_cover_circle"))
        val songRow = item("main/res/layout/item_song.xml")
        assertTrue("歌曲行封面尺寸与父槽位一致，避免父容器裁切出伪八边形",
            songRow.substringAfter("android:id=\"@+id/song_cover\"").substringBefore("android:contentDescription")
                .let { it.contains("android:layout_width=\"@dimen/song_check_slot\"") &&
                    it.contains("android:layout_height=\"@dimen/song_check_slot\"") })
        assertFalse("不得残留纯 PNG 诊断分支",
            cl.contains("if (!rounded) return BitmapFactory.decodeResource"))
    }

    @Test
    fun onlineResultExposesFullBatchControls() {
        val xml = item("main/res/layout/fragment_online.xml")
        listOf("online_select", "online_download_all", "online_select_count", "online_select_all",
            "online_select_cancel", "online_batch_bar", "online_batch_download", "online_batch_favorite",
            "online_batch_playlist", "online_batch_queue", "online_batch_more").forEach { id ->
            assertTrue("在线结果态缺少 $id", xml.contains("@+id/$id"))
        }
        val kt = item("main/java/com/gusi/music/local/ui/OnlineFragment.kt")
        assertTrue("在线结果态接入 SelectionManager 与 TrackAdapter",
            kt.contains("private val selection = SelectionManager") && kt.contains("resultAdapter = TrackAdapter("))
        assertTrue("在线歌单支持一键全部下载与批量下载进度",
            kt.contains("downloadAllVisible()") && kt.contains("showBatchProgressDialog(requireContext(), picked)") &&
                kt.contains("BatchOps.downloadable(currentTracks)"))
        assertTrue("批量动作覆盖喜欢/歌单/队列/更多",
            kt.contains("BatchOps.Action.FAVORITE_ADD") && kt.contains("BatchOps.Action.ADD_TO_PLAYLIST") &&
                kt.contains("PlaybackManager.appendToQueue(picked.map { it.id })") &&
                kt.contains("Ui.batchActions(requireContext(), picked)"))
        assertTrue("返回键先退出多选再返回广场",
            kt.substringAfter("fun handleBack(): Boolean").substringBefore("private fun exitResult")
                .let { it.contains("selection.selectionEnabled") && it.contains("selection.exit()") })
    }

    @Test
    fun longPressOpensSingleTrackMenuEverywhere() {
        val adapter = item("main/java/com/gusi/music/local/ui/TrackAdapter.kt")
        assertTrue("长按歌曲栏/封面/歌名/副标题均弹出操作菜单",
            listOf("b.root.setOnLongClickListener", "b.songCover.setOnLongClickListener",
                "b.songTitle.setOnLongClickListener", "b.songSub.setOnLongClickListener",
                "val showMenu = { onMoreClick(position); true }").all { adapter.contains(it) })
        val ui = item("main/java/com/gusi/music/local/ui/Ui.kt")
        assertTrue("单曲菜单保留多选入口", ui.contains("onMultiSelect: (() -> Unit)? = null") &&
            ui.contains("menu.menu.add(\"多选（批量操作）\")"))
        listOf("DetailActivity.kt", "SongsFragment.kt", "OnlineFragment.kt").forEach { name ->
            assertTrue("$name 传入多选入口",
                item("main/java/com/gusi/music/local/ui/$name").contains("onMultiSelect = { selection.enter("))
        }
    }

    @Test
    fun moreButtonUsesThinSmallDotsVector() {
        val row = item("main/res/layout/item_song.xml")
        assertTrue("更多按钮使用自绘细三点矢量并保留触控热区",
            row.contains("android:src=\"@drawable/ic_more_dots\"") &&
                row.contains("android:padding=\"10dp\"") &&
                row.contains("android:layout_width=\"@dimen/song_more_size\"") &&
                !row.contains("@android:drawable/ic_menu_more"))
        val vector = item("main/res/drawable/ic_more_dots.xml")
        assertTrue("三点半径小且细", vector.contains("a1.3,1.3") && vector.contains("M5.6,12") &&
            vector.contains("M12,12") && vector.contains("M18.4,12"))
    }

    @Test
    fun onlineBatchViewsInflateWithoutCrash() {
        val main = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        main.showTab("online")
        assertNotNull(main.findViewById<View>(R.id.online_select))
        assertNotNull(main.findViewById<View>(R.id.online_select_bar))
        assertNotNull(main.findViewById<View>(R.id.online_batch_bar))
        assertNotNull(main.findViewById<View>(R.id.online_download_all))
    }

    @Test
    fun versionIncrementedTo1026() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.42（code 40）",
            gradle.contains("versionCode = 48") && gradle.contains("versionName = \"1.0.47\""))
        assertTrue("关于弹窗同步 1.0.42",
            item("main/java/com/gusi/music/local/ui/SettingsFragment.kt").contains(".setMessage(\"古四音乐 v1.0.47\")"))
    }
}
