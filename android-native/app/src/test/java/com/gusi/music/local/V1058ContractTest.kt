package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.57 网页 / v1.0.48 Android：全屏播放喜欢/不喜欢独立悬浮钮 + 面板瘦身与图标可辨识（Apple HIG Layout）。 */
class V1058ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun webPrefButtonsIndependentAroundDisc() {
        val html = root("ui/app/index.html")
        val css = root("ui/app/assets/app.css")
        val js = root("ui/app/assets/app.js")
        assertTrue("喜欢/不喜欢两个独立悬浮钮在唱片区、面板外",
            html.contains("id=\"lf-dislike\"") && html.contains("lf-pref-dislike") &&
                html.contains("id=\"lf-love\"") && html.contains("lf-pref-love") &&
                html.indexOf("id=\"lf-dislike\"") < html.indexOf("<div class=\"lf-panel\">") &&
                html.indexOf("id=\"lf-love\"") < html.indexOf("<div class=\"lf-panel\">"))
        assertTrue("成对胶囊无文字 + aria 状态（v1.0.58）", html.contains("lf-pref-pair") &&
            !html.contains("lf-pref-label") && html.contains("aria-pressed=\"false\""))
        assertTrue("成对胶囊右下 + 独立状态色 + pop 反馈（v1.0.58）",
            css.contains("GUSI_V1058_PLAYER_REFINE_BEGIN") &&
                css.contains(".lf-pref-pair") &&
                css.contains(".lf-pref-love.on") && css.contains(".lf-pref-dislike.on") &&
                css.contains("@keyframes lf-pref-pop"))
        assertTrue("不喜欢真功能接线（服务端 dislike 规则 + 互斥）",
            js.contains("/api/dislike/toggle") && js.contains("/api/dislike-rules") &&
                js.contains("已不喜欢，将显著减少推送这首歌") && js.contains("已取消不喜欢"))
        val api = root("server/src/web/api.ts")
        assertTrue("服务端 dislike toggle/rules 路由 + 快照落盘 + 喜欢互斥清规则",
            api.contains("'/web/api/dislike/toggle'") && api.contains("'/web/api/dislike-rules'") &&
                api.contains("createSnapshot()") && api.contains("clearDislikeRule"))
    }

    @Test
    fun webPanelSlimAndIconsRecognizable() {
        val css = root("ui/app/assets/app.css")
        val js = root("ui/app/assets/app.js")
        val html = root("ui/app/index.html")
        assertTrue("面板瘦身：限宽 720、波形 28、播放键 52、标题 14",
            css.contains("width: min(720px, 100%)") && css.contains("height: 28px") &&
                css.contains(".icon-btn.play { width: 52px; height: 52px; }") &&
                css.contains(".lf-dock-title { font-size: 14px; }"))
        assertTrue("次级键命中 44/视觉 40 + 去文字标签只留图标（v1.0.58）",
            css.contains("width: 44px; height: 44px") && css.contains("inset: 2px") &&
                !html.contains("lf-btn-label") && !js.contains("lf-btn-label"))
        assertTrue("顺序图标为三行右箭头，与单曲闭环/随机交叉形态区分",
            js.contains("M4 6h11M13 3l3 3-3 3") && js.contains("SVG_LOOP") && js.contains("SVG_SHUFFLE"))
        assertTrue("Service Worker 缓存递增至 gusi-v35", root("ui/app/sw.js").contains("gusi-v35"))
    }

    @Test
    fun androidPrefFabsAndSlimPanel() {
        for (p in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = main(p)
            assertTrue("$p 喜欢/不喜欢成对胶囊在面板外无文字（v1.0.48）",
                xml.contains("player_pref_pair") &&
                    xml.indexOf("player_pref_pair") < xml.indexOf("player_panel") &&
                    xml.contains("@drawable/bg_pref_fab") &&
                    xml.contains("@drawable/ic_heart_slash_off") &&
                    !xml.contains("android:text=\"不喜欢\"") && !xml.contains("android:text=\"喜欢\""))
            val panel = xml.substring(xml.indexOf("player_panel"))
            assertFalse("$p 面板内不再含偏好钮", panel.contains("player_fav\"") || panel.contains("player_dislike\""))
            assertTrue("$p 模式/下载去微标签只留图标（v1.0.48）", !xml.contains("android:text=\"模式\"") && !xml.contains("android:text=\"下载\""))
            assertTrue("$p 触控目标 48dp", xml.contains("@dimen/player_control"))
        }
        val act = main("java/com/gusi/music/local/ui/PlayerActivity.kt")
        assertTrue("成对胶囊两钮独立点击 + 选中态底色描边同步（v1.0.48）",
            act.contains("b.playerFav.setOnClickListener") && act.contains("b.playerDislike.setOnClickListener") &&
                act.contains("bg_pref_fab_on_love") && act.contains("bg_pref_fab_on_dislike"))
        assertTrue("悬浮钮 drawable 令牌化",
            main("res/drawable/bg_pref_fab.xml").contains("@color/card") &&
                main("res/drawable/bg_pref_fab_on_love.xml").contains("?attr/gusiAccentSoft") &&
                main("res/drawable/bg_pref_fab_on_dislike.xml").contains("@color/danger_soft"))
    }

    @Test
    fun versionsBumped() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 49") && gradle.contains("versionName = \"1.0.48\""))
    }
}
