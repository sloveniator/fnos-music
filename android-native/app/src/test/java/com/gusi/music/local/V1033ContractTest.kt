package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.33 → v1.0.36：偏好组独立位于歌名下/滑轨上，底部 5 槽控制栏等权对齐并按 8px 基线分组。 */
class V1033ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun songDownloadSitsInAlignedControlRowAndFavoriteMovedToPreferenceGroup() {
        for (p in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = read(p)
            val favIdx = xml.indexOf("android:id=\"@+id/player_fav\"")
            val dlIdx = xml.indexOf("android:id=\"@+id/player_download_song\"")
            assertTrue("$p 需同时具备喜欢与单曲下载", favIdx > 0 && dlIdx > favIdx)
            val controlStart = xml.lastIndexOf("<ImageButton", xml.indexOf("android:id=\"@+id/player_mode\""))
            val controlRow = xml.substring(controlStart, xml.indexOf("</LinearLayout>", dlIdx))
            val ids = listOf("player_mode", "player_prev", "player_play", "player_next", "player_download_song")
            val buttons = ids.map { id ->
                Regex("<ImageButton[^>]*android:id=\"@\\+id/$id\"[^>]*/>").find(controlRow)?.groupValues?.get(0)
                    ?: error("$p 控制栏缺少 $id")
            }
            for (btn in buttons) {
                assertTrue("$p 控制栏按钮需等权布局", (btn.contains("android:layout_width=\"0dp\"") && btn.contains("android:layout_weight=\"1\"")) ||
                    btn.contains("android:layout_width=\"match_parent\""))
                assertTrue("$p 控制栏按钮需同高", btn.contains("android:layout_height=\"@dimen/player_control_big\"") ||
                    btn.contains("android:layout_height=\"@dimen/player_control\""))
                assertTrue("$p 控制栏按钮需同系无边框与语义着色",
                    (btn.contains("?attr/selectableItemBackgroundBorderless") || btn.contains("@drawable/bg_circle")) &&
                        btn.contains("android:tint=\"@color/"))
            }
            val dl = buttons.last()
            assertTrue("$p 单曲下载需单曲箭头与描述", dl.contains("@drawable/ic_player_download") && dl.contains("android:contentDescription=\"下载当前歌曲\""))
            assertFalse("$p 不得再出现文字胶囊", xml.contains("@drawable/bg_setting_action") || xml.contains("android:text=\"下载歌曲\""))
            // v1.0.49：标题/歌手在面板曲目行，喜欢/不喜欢移至唱片周边独立悬浮钮（面板外）
            val panel = xml.substring(xml.indexOf("android:id=\"@+id/player_panel\""))
            val trackRow = panel.substring(0, panel.indexOf("android:id=\"@+id/player_seek_row\""))
            assertTrue("$p 面板曲目行含标题且不含偏好钮", trackRow.contains("player_title") && !trackRow.contains("player_fav"))
            assertTrue("$p 偏好双圆钮在面板外封面组合下方正中", xml.indexOf("player_pref_duo") in 1 until xml.indexOf("android:id=\"@+id/player_panel\""))
            assertFalse("$p 曲目行不夹带单曲下载", trackRow.contains("player_download_song"))
            assertTrue("$p 底部内容区按 8px 基线留白", xml.contains("@dimen/space_100") &&
                (xml.contains("@dimen/space_150") || xml.contains("@dimen/space_050")))
        }
    }

    @Test
    fun topRightManagerEntryRemainsDistinctAndSongDownloadStillCallsDownloadCurrent() {
        for (p in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = read(p)
            val manager = Regex("<ImageButton[^>]*android:id=\"@\\+id/player_download\"[^>]*/>").find(xml)?.groupValues?.get(0).orEmpty()
            assertTrue("$p 右上角仍为下载管理器图标", manager.contains("@drawable/ic_download_manager"))
            assertTrue("$p 右上角仍为下载管理器描述", manager.contains("android:contentDescription=\"下载管理器\""))
        }
        val src = read("java/com/gusi/music/local/ui/PlayerActivity.kt")
        assertTrue("右上角仍进入下载管理器", src.contains("b.playerDownload.setOnClickListener { startActivity(Intent(this, DownloadManagerActivity::class.java)) }"))
        assertTrue("单曲下载仍调用 downloadCurrent", src.contains("b.playerDownloadSong.setOnClickListener { downloadCurrent() }"))
        assertFalse("图标按钮不再需要 TextView compoundDrawable tint", src.contains("compoundDrawablesRelative"))
        assertTrue("返回播放页需按数据库状态重绘收藏态", src.contains("override fun onResume()") && src.contains("render(PlaybackManager.snapshot())"))
    }

    @Test
    fun versionIs1034Code35() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 50"))
        assertTrue(gradle.contains("versionName = \"1.0.49\""))
        assertTrue(read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains("古四音乐 v1.0.49"))
        assertTrue(File("../tools/build-release-signed.bat").readText(Charsets.UTF_8).contains("gusi-music-local-1.0.49-release.apk"))
    }
}
