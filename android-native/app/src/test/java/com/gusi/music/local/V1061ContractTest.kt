package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.60 网页 / v1.0.50 Android：喜欢/不喜欢按设备形态分规则摆放并靠近专辑。 */
class V1061ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun webFormRules() {
        val html = root("ui/app/index.html")
        val css = root("ui/app/assets/app.css")
        val js = root("ui/app/assets/app.js")
        assertTrue("双圆钮在专辑组合内、面板外，喜欢左不喜欢右",
            html.contains("lf-pref-duo") &&
                html.indexOf("id=\"lf-love\"") < html.indexOf("id=\"lf-dislike\"") &&
                html.indexOf("lf-pref-duo") < html.indexOf("<div class=\"lf-panel\">"))
        assertTrue("第五轮 CSS 层：宽屏双钮常显、窄屏专辑歌词二选一、双钮贴专辑 20px",
            css.contains("GUSI_V1060_PLAYER_R5_BEGIN") &&
                css.contains("@media (min-width: 901px)") &&
                css.contains(".lyric-full:not(.lf-no-lyrics) .lf-disc-wrap { display: none; }") &&
                css.contains("top: calc(50% + min(170px, 32vh) + 20px)"))
        assertTrue("形态判定 901px + 默认值按形态 + resize 重算 + 文案语义",
            js.contains("matchMedia('(min-width: 901px)')") &&
                js.contains("lfWide") && js.contains("gusi_lf_lyrics") &&
                js.contains("addEventListener('resize'") &&
                js.contains("显示专辑") && js.contains("隐藏歌词"))
        assertTrue("SW 缓存 gusi-v40", root("ui/app/sw.js").contains("gusi-v40"))
    }

    @Test
    fun androidFormRules() {
        val port = main("res/layout/activity_player.xml")
        val land = main("res/layout-land/activity_player.xml")
        for ((name, xml) in listOf("竖屏" to port, "横屏" to land)) {
            assertTrue("$name 专辑组 id + 双钮在组内紧贴专辑下方 20dp + 面板外",
                xml.contains("player_cover_wrap") && xml.contains("player_pref_duo") &&
                    xml.contains("android:layout_marginTop=\"@dimen/space_250\"") &&
                    xml.indexOf("player_pref_duo") < xml.indexOf("player_panel") &&
                    xml.indexOf("player_fav") < xml.indexOf("player_dislike"))
        }
        assertTrue("竖屏默认歌词 gone（默认专辑+双钮）",
            port.contains("player_lyrics_wrap") &&
                port.substring(port.indexOf("player_lyrics_wrap")).contains("android:visibility=\"gone\""))
        val act = main("java/com/gusi/music/local/ui/PlayerActivity.kt")
        assertTrue("形态判定 + 默认值按形态 + 竖屏二选一/横屏常显 + 文案语义",
            act.contains("isPortraitForm") && act.contains("ORIENTATION_PORTRAIT") &&
                act.contains("storedLyrics") && act.contains("b.playerCoverWrap") &&
                act.contains("View.INVISIBLE") &&
                act.contains("显示专辑") && act.contains("隐藏歌词"))
    }

    @Test
    fun versionsBumped() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 54") && gradle.contains("versionName = \"1.0.50\""))
    }
}
