package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** v1.0.42：首页顶部框架美化、大字体全宽名言卡与 2×2 / 2×1 / 2×1 快捷入口契约。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1041ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun quoteCardIsFullWidthAndReadableWithoutTopCrowding() {
        val home = read("res/layout/fragment_home.xml")
        val dims = read("res/values/dimens.xml")
        val top = home.substring(home.indexOf("顶部两端对齐"), home.indexOf("4 个入口卡片"))
        assertTrue("顶栏仅保留设置/搜索/登录且不撑高留白",
            top.contains("android:minHeight=\"48dp\"") && !top.contains("@dimen/header_height"))
        val quote = home.substring(home.indexOf("@+id/home_quote_box"), home.indexOf("4 个入口卡片"))
        assertTrue("名言卡全宽并带独立柔和背景与强调竖条",
            quote.contains("android:layout_width=\"match_parent\"") &&
                quote.contains("android:background=\"@drawable/bg_home_quote\"") &&
                quote.contains("?attr/gusiAccent"))
        assertTrue("名言字号 >= 14sp、作者 >= 11sp",
            Regex("""<dimen name="text_home_quote">(\d+)sp""").find(dims)!!.groupValues[1].toInt() >= 14 &&
                Regex("""<dimen name="text_home_quote_author">(\d+)sp""").find(dims)!!.groupValues[1].toInt() >= 11)
        assertTrue("名言由正文与作者两行组成且允许 3 行折行",
            quote.contains("android:maxLines=\"3\"") && quote.contains("@+id/home_quote_author"))
    }

    @Test
    fun quickEntriesFormTwoSquaresPlusTwoWideBars() {
        val home = read("res/layout/fragment_home.xml")
        val dims = read("res/values/dimens.xml")
        val fav = home.indexOf("@+id/home_entry_favorite")
        val pl = home.indexOf("@+id/home_entry_playlists")
        val recent = home.indexOf("@+id/home_entry_recent")
        val songs = home.indexOf("@+id/home_entry_songs")
        assertTrue("四入口顺序保持 我喜欢/我的歌单/历史播放记录/全部歌曲",
            listOf(fav, pl, recent, songs).let { it.all { x -> x >= 0 } && it == it.sorted() })
        val squares = home.substring(home.indexOf("4 个入口卡片"), recent)
        assertTrue("仅前两个入口为等比大正方形卡片",
            squares.contains("com.gusi.music.local.ui.SquareLinearLayout") &&
                Regex("""<com\.gusi\.music\.local\.ui\.SquareLinearLayout""").findAll(squares).count() == 2 &&
                squares.contains("我的喜欢") && squares.contains("我的歌单") &&
                squares.contains("android:layout_weight=\"1\"") &&
                squares.contains("@dimen/home_entry_gap"))
        val bars = home.substring(recent)
        assertTrue("后两个入口为全宽长扁长方形卡片且叠放下方",
            bars.contains("android:layout_width=\"match_parent\"") &&
                Regex("""android:layout_height="@dimen/home_entry_bar_height"""").findAll(bars).count() == 2 &&
                bars.contains("历史播放记录") && bars.contains("全部歌曲") &&
                bars.contains("android:layout_marginTop=\"@dimen/home_entry_gap\""))
        assertTrue("长条高度明显小于正方形宽度",
            Regex("""<dimen name="home_entry_bar_height">(\d+)dp""").find(dims)!!.groupValues[1].toInt() <= 64)
        val square = read("java/com/gusi/music/local/ui/SquareLinearLayout.kt")
        assertTrue("正方形容器按实测宽度强制 1:1",
            square.contains("MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY)") &&
                square.contains("setMeasuredDimension(measuredWidth, measuredWidth)"))
        assertFalse("快捷入口不再是一行 4 个圆形纯图标", home.contains("4 个无外框的圆形纯图标"))
    }

    @Test
    fun quickEntriesKeepClickActionsAndSpringFeedback() {
        val frag = read("java/com/gusi/music/local/ui/HomeFragment.kt")
        assertTrue("四个入口点击行为保持不变",
            frag.contains("b.homeEntryFavorite.setOnClickListener") &&
                frag.contains("openLibrary(PlaylistsFragment.SECTION_FAV_SONGS)") &&
                frag.contains("b.homeEntryPlaylists.setOnClickListener") &&
                frag.contains("openLibrary(PlaylistsFragment.SECTION_CREATED)") &&
                frag.contains("b.homeEntryRecent.setOnClickListener") &&
                frag.contains("putExtra(\"type\", \"recent\")") &&
                frag.contains("b.homeEntrySongs.setOnClickListener") &&
                frag.contains("showTab(\"songs\")"))
        assertTrue("卡片入口接入弹簧按压与名言点击重试",
            frag.contains("listOf(b.homeEntryFavorite, b.homeEntryPlaylists, b.homeEntryRecent, b.homeEntrySongs)") &&
                frag.contains("Motion.springTap(b.homeQuoteBox)"))
    }

    @Test
    fun versionIncrementedTo1041() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.42（code 42）",
            gradle.contains("versionCode = 45") && gradle.contains("versionName = \"1.0.44\""))
        assertTrue("关于弹窗同步 1.0.42",
            read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains(".setMessage(\"古四音乐 v1.0.44\")"))
        assertTrue("发布脚本同步 1.0.42",
            File("../tools/build-release-signed.bat").readText(Charsets.UTF_8)
                .contains("gusi-music-local-1.0.44-release.apk"))
    }
}
