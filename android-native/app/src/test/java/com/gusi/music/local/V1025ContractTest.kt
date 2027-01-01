package com.gusi.music.local

import android.view.View
import com.gusi.music.local.library.BatchDownloader
import com.gusi.music.local.library.BatchOps
import com.gusi.music.local.model.Track
import com.gusi.music.local.playback.PlaybackService
import com.gusi.music.local.ui.BatchProgressDialog
import com.gusi.music.local.ui.DetailActivity
import com.gusi.music.local.ui.MainActivity
import com.gusi.music.local.ui.SelectionManager
import com.gusi.music.local.ui.TrackAdapter
import com.gusi.music.local.ui.Ui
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

/** v1.0.25：歌单/歌曲列表排版重构、多选与批量操作、批量下载进度与重试契约。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1025ContractTest {

    private fun item(path: String): String = File("src/$path").readText(Charsets.UTF_8)

    @Test
    fun songRowTypographyColumnsAndEllipsisAreConstrained() {
        val row = item("main/res/layout/item_song.xml")
        assertTrue("标题/副标题/时长使用尺寸档位字号",
            row.contains("android:textSize=\"@dimen/text_row\"") &&
                row.contains("android:textSize=\"@dimen/text_sub\"") &&
                row.contains("android:minHeight=\"@dimen/row_height\""))
        assertTrue("文本列 minWidth=0dp 保障长文本省略",
            row.contains("android:layout_weight=\"1\" android:minWidth=\"0dp\""))
        assertTrue("歌名与歌手/专辑单行截断",
            Regex("android:id=\"@\\+id/song_(title|sub)\"[\\s\\S]*?android:maxLines=\"1\" android:ellipsize=\"end\"")
                .containsMatchIn(row))
        assertTrue("时长与更多按钮固定列宽且右对齐",
            row.contains("android:layout_width=\"@dimen/song_dur_width\"") &&
                row.contains("android:gravity=\"end\"") &&
                row.contains("android:layout_width=\"@dimen/song_more_size\""))
        assertTrue("复选框与封面共享固定槽位，切换选择态不跳动",
            row.contains("android:id=\"@+id/song_check\"") &&
                row.contains("android:id=\"@+id/song_cover\"") &&
                row.contains("@dimen/song_check_slot"))
        val base = item("main/res/values/dimens.xml")
        val rowSp = Regex("<dimen name=\"text_row\">(\\d+)sp").find(base)!!.groupValues[1].toInt()
        val subSp = Regex("<dimen name=\"text_sub\">(\\d+)sp").find(base)!!.groupValues[1].toInt()
        assertTrue("手机默认字号收敛", rowSp <= 13 && subSp <= 11)
        val land = item("main/res/values-land/dimens.xml")
        val landRow = Regex("<dimen name=\"text_row\">(\\d+)sp").find(land)!!.groupValues[1].toInt()
        assertTrue("横屏字号同步收敛", landRow <= 12)
    }

    @Test
    fun selectionStateTransitionsAreDeterministic() {
        val snapshots = mutableListOf<Pair<Boolean, Set<Long>>>()
        val sel = SelectionManager { enabled, ids -> snapshots += enabled to ids }
        sel.enter(1L)
        assertEquals(true to setOf(1L), snapshots.last())
        sel.onToggleSelect(2L)
        assertEquals(setOf(1L, 2L), snapshots.last().second)
        sel.onToggleSelect(1L)
        assertEquals(setOf(2L), snapshots.last().second)
        sel.selectAll(listOf(1L, 2L, 3L))
        assertEquals(setOf(1L, 2L, 3L), snapshots.last().second)
        sel.clear()
        assertEquals(emptySet<Long>(), snapshots.last().second)
        sel.exit()
        assertEquals(false to emptySet<Long>(), snapshots.last())
    }

    @Test
    fun batchOpsDeriveOnlyApplicableActions() {
        val online = Track(id = 11, uri = "${PlaybackService.PENDING_SCHEME}netease:song:1", title = "A", artist = "X", album = "AL", source = Track.SOURCE_ONLINE)
        val tmp = File.createTempFile("v1025", ".mp3").apply { deleteOnExit() }
        val local = Track(id = 12, uri = "file://${tmp.absolutePath.replace('\\', '/')}", title = "B", artist = "Y", album = "AL")
        val trashed = Track(id = 13, uri = "file://${tmp.absolutePath.replace('\\', '/')}", title = "C", artist = "Z", album = "AL", deleted = true)
        val favIds = setOf(local.id)

        val actions = BatchOps.availableActions(listOf(online, local, trashed), favIds)
        assertTrue(BatchOps.Action.DOWNLOAD in actions)
        assertTrue(BatchOps.Action.FAVORITE_ADD in actions)
        assertTrue(BatchOps.Action.TRASH in actions)
        assertTrue(BatchOps.Action.RESTORE in actions)
        assertTrue(BatchOps.Action.PURGE in actions)
        assertEquals(listOf(online), BatchOps.downloadable(listOf(online, local, trashed)))

        val allFav = BatchOps.availableActions(listOf(local), setOf(local.id))
        assertTrue(BatchOps.Action.FAVORITE_REMOVE in allFav)
        assertFalse(BatchOps.Action.FAVORITE_ADD in allFav)
        assertFalse(BatchOps.Action.DOWNLOAD in BatchOps.availableActions(listOf(local)))

        assertTrue(Ui.batchActionLabel(BatchOps.Action.DOWNLOAD, listOf(online, local), emptySet()).contains("1 首"))
        assertTrue(Ui.batchActionLabel(BatchOps.Action.TRASH, listOf(online, local), emptySet()).contains("1 首"))
    }

    @Test
    fun batchDownloadStateTracksProgressAndFailureRetry() {
        fun st(status: BatchDownloader.Status, id: Long) = BatchDownloader.Item(id, "t$id", status)
        val s = BatchDownloader.State(listOf(
            st(BatchDownloader.Status.SUCCESS, 1),
            st(BatchDownloader.Status.FAILED, 2),
            st(BatchDownloader.Status.RUNNING, 3),
            st(BatchDownloader.Status.WAITING, 4),
        ), runningId = 3L)
        assertEquals(4, s.total)
        assertEquals(2, s.done)
        assertEquals(1, s.succeeded)
        assertEquals(1, s.failed)
        assertEquals(50, s.percent)
        assertEquals("t3", s.runningTitle)
        assertEquals(listOf(2L), s.failedIds)
        assertFalse(s.isFinished)
        assertTrue(BatchDownloader.State(listOf(st(BatchDownloader.Status.SUCCESS, 1))).isFinished)
    }

    @Test
    fun detailSongsAndProgressDialogsExposeBatchControls() {
        val detail = item("main/res/layout/activity_detail.xml")
        listOf("detail_download_all", "detail_select", "detail_select_all", "detail_select_cancel",
            "detail_batch_download", "detail_batch_favorite", "detail_batch_playlist",
            "detail_batch_queue", "detail_batch_more", "detail_normal_actions", "detail_select_actions")
            .forEach { assertTrue("歌单详情缺少 $it", detail.contains("@+id/$it")) }
        val songs = item("main/res/layout/fragment_songs.xml")
        listOf("songs_select", "songs_select_all", "songs_select_cancel", "songs_batch_bar",
            "songs_batch_download", "songs_batch_more").forEach {
            assertTrue("歌曲列表缺少 $it", songs.contains("@+id/$it"))
        }
        val detailKt = item("main/java/com/gusi/music/local/ui/DetailActivity.kt")
        assertTrue("详情页副标题按基准文案渲染，避免重复追加",
            detailKt.contains("b.detailSub.text = \"\$baseSub · \${tracks.size} 首\""))
        assertTrue("单曲下载入口保留",
            item("main/java/com/gusi/music/local/ui/Ui.kt").contains("menu.menu.add(\"下载到本地\")") &&
                item("main/java/com/gusi/music/local/ui/PlayerActivity.kt").contains("downloadCurrent()"))
        assertTrue("进度弹窗含重试且列表与按钮区域隔离",
            item("main/res/layout/dialog_batch_progress.xml").let {
                it.contains("@+id/batch_progress_retry") && it.contains("android:layout_height=\"0dp\"") &&
                    it.contains("android:layout_weight=\"1\"") && it.contains("@+id/batch_progress_close")
            })
        assertTrue("TrackAdapter 支持多选宿主与长按进入",
            item("main/java/com/gusi/music/local/ui/TrackAdapter.kt").let {
                it.contains("interface SelectionHost") && it.contains("setOnLongClickListener") &&
                    it.contains("b.songCheck.isChecked = selected")
            })
        assertTrue("批量动作面板使用独立取消按钮",
            item("main/res/layout/dialog_action_sheet.xml").contains("@+id/action_sheet_cancel"))
        assertTrue("下载失败清理坏直链缓存，保证重试可重新解析",
            item("main/java/com/gusi/music/local/library/Downloader.kt").let {
                it.contains("invalidateFailedUrl") && it.contains("clearOnlinePlayUrl")
            })
    }

    @Test
    @Config(qualifiers = "land")
    fun detailAndSongsBatchViewsInflateWithoutCrash() {
        val detail = Robolectric.buildActivity(DetailActivity::class.java).setup().get()
        assertNotNull(detail.findViewById<View>(R.id.detail_download_all))
        assertNotNull(detail.findViewById<View>(R.id.detail_batch_bar))
        val main = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        main.showTab("songs")
        val progress = BatchProgressDialog(main, emptyList())
        assertNotNull(progress)
    }

    @Test
    fun versionIncrementedTo1025() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.42（code 40）",
            gradle.contains("versionCode = 48") && gradle.contains("versionName = \"1.0.47\""))
        assertTrue("关于弹窗同步 1.0.42",
            item("main/java/com/gusi/music/local/ui/SettingsFragment.kt").contains(".setMessage(\"古四音乐 v1.0.47\")"))
    }
}
