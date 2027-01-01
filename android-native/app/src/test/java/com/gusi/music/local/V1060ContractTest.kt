package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.59 网页 / v1.0.49 Android：音效进设置 + 歌词切换联动双圆钮 + 唱片封面加大到 65%。 */
class V1060ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun webSfxInSettingsLyricsToggleAndBiggerDiscCover() {
        val html = root("ui/app/index.html")
        val css = root("ui/app/assets/app.css")
        val js = root("ui/app/assets/app.js")
        assertTrue("播放界面无音效钮，设置页播放偏好有音效入口行+状态",
            !html.contains("id=\"btn-sfx\"") && !html.contains("id=\"lf-sfx\"") &&
                js.contains("set-sfx-open") && js.contains("set-sfx-state") &&
                js.contains("toggleSfxPanel()") && html.contains("id=\"sfx-panel\""))
        assertTrue("歌词切换钮在左组原音效位，状态持久化默认显示",
            html.contains("id=\"lf-lyric\"") && html.contains("aria-pressed=\"true\"") &&
                js.contains("gusi_lf_lyrics") && js.contains("applyLfLyrics") &&
                js.contains("lf-no-lyrics"))
        assertTrue("双圆钮独立圆形居中，歌词模式隐藏不拦截",
            html.contains("lf-pref-duo") && !html.contains("lf-pref-pair") &&
                css.contains("GUSI_V1059_PLAYER_R4_BEGIN") &&
                css.contains("width: 60px; height: 60px") &&
                css.contains(".lyric-full:not(.lf-no-lyrics) .lf-pref-duo") &&
                css.contains("pointer-events: none") &&
                css.contains(".lyric-full.lf-no-lyrics .lf-body { display: none; }"))
        assertTrue("唱片中心封面 65%，黑胶外圈保留",
            css.contains(".lf-disc-inner { width: 65%; height: 65%; margin: -32.5% 0 0 -32.5%; }"))
        assertTrue("SW 缓存 gusi-v36", root("ui/app/sw.js").contains("gusi-v36"))
    }

    @Test
    fun androidSfxInSettingsLyricsToggleAndBiggerDiscCover() {
        for (p in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = main(p)
            assertTrue("$p 顶栏歌词切换钮、无音效钮、双圆钮默认 gone、歌词容器 id",
                xml.contains("player_lyric_toggle") && xml.contains("@drawable/ic_lyrics") &&
                    !xml.contains("player_eq") &&
                    xml.contains("player_pref_duo") && xml.contains("player_lyrics_wrap") &&
                    xml.contains("@dimen/player_pref_btn") &&
                    xml.indexOf("player_dislike") < xml.indexOf("player_fav"))
            val panel = xml.substring(xml.indexOf("player_panel"))
            assertFalse("$p 面板内不含偏好钮", panel.contains("player_fav\"") || panel.contains("player_dislike\""))
        }
        val act = main("java/com/gusi/music/local/ui/PlayerActivity.kt")
        assertTrue("歌词显隐联动双钮 + 持久化 + 交叉淡入",
            act.contains("applyLyricsMode") && act.contains("player_show_lyrics") &&
                act.contains("b.playerPrefDuo") && act.contains("b.playerLyricsWrap") &&
                !act.contains("playerEq"))
        val settings = main("java/com/gusi/music/local/ui/SettingsFragment.kt")
        assertTrue("设置页播放与交互有音效入口打开 EQ",
            settings.contains("\"音效\"") && settings.contains("AudioFxActivity::class.java") &&
                settings.contains("R.drawable.ic_player_eq"))
        assertTrue("偏好钮底为独立圆形",
            main("res/drawable/bg_pref_fab.xml").contains("android:shape=\"oval\"") &&
                main("res/drawable/bg_pref_fab_on_love.xml").contains("android:shape=\"oval\""))
        val dimens = main("res/values/dimens.xml")
        assertTrue("唱片封面 143/220=65% + 双圆钮 56dp",
            dimens.contains("player_disc_label\">143dp") &&
                dimens.contains("player_cover\">220dp") &&
                dimens.contains("player_pref_btn\">56dp"))
    }

    @Test
    fun versionsBumped() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 50") && gradle.contains("versionName = \"1.0.49\""))
    }
}
