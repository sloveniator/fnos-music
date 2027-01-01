package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.58 网页 / v1.0.50 Android：全屏播放精修——去标签、成对爱心钮、双封面、拖动显时、平衡布局、随机切歌修复。 */
class V1059ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun webNoLabelsPrefPairAndDualCover() {
        val html = root("ui/app/index.html")
        val css = root("ui/app/assets/app.css")
        val js = root("ui/app/assets/app.js")
        assertFalse("模式/音效/音量无文字标签", html.contains("lf-btn-label") || js.contains("lf-btn-label"))
        assertTrue("喜欢/不喜欢双圆钮（喜欢左、不喜欢右、无文字）",
            html.contains("lf-pref-duo") && html.contains("lf-slash") &&
                !html.contains("lf-pref-label") && !html.contains("lf-pref-pair") &&
                html.indexOf("id=\"lf-dislike\"") < html.indexOf("id=\"lf-love\"") &&
                html.indexOf("lf-pref-duo") < html.indexOf("<div class=\"lf-panel\">"))
        assertTrue("双封面：封套完整露出 + 中心标 65%（v1.0.59 加大）",
            css.contains("GUSI_V1059_PLAYER_R4_BEGIN") &&
                css.contains("width: clamp(230px, 52%, 320px)") &&
                css.contains(".lf-disc-inner { width: 65%") &&
                html.contains("id=\"lf-sleeve-cover\"") && html.contains("id=\"lf-disc-cover\""))
        assertTrue("传输行平衡：左[模式,歌词] 右[音量]，左右组居中镜像，音效钮已移除",
            html.indexOf("id=\"lf-mode\"") < html.indexOf("id=\"lf-lyric\"") &&
                html.indexOf("id=\"lf-lyric\"") < html.indexOf("id=\"lf-prev\"") &&
                !html.contains("id=\"lf-sfx\"") && !html.contains("id=\"btn-sfx\"") &&
                html.indexOf("id=\"lf-next\"") < html.indexOf("id=\"lf-vol-ico\"") &&
                css.contains(".lf-side { gap: 8px; justify-self: center; }"))
    }

    @Test
    fun webSeekTimesOnScrubAndShuffleFix() {
        val html = root("ui/app/index.html")
        val css = root("ui/app/assets/app.css")
        val js = root("ui/app/assets/app.js")
        assertTrue("时长气泡默认隐藏、拖动浮现，进度轴 slider 语义",
            html.contains("lf-seek-times") && html.contains("role=\"slider\"") &&
                html.contains("aria-valuetext") &&
                css.contains(".lf-panel.scrubbing .lf-seek-times") &&
                js.contains("lfShowTimes(true)") && js.contains("lfShowTimes(false)"))
        assertTrue("随机切歌 const step 修复为 let",
            js.contains("let step = Math.floor(Math.random() * remaining)") &&
                !js.contains("const step = Math.floor(Math.random() * remaining)"))
        assertTrue("Service Worker 缓存 gusi-v38 + 预缓存补齐动效/shader",
            root("ui/app/sw.js").let {
                it.contains("gusi-v38") && it.contains("gushi-motion.js") &&
                    it.contains("paper-shaders/shaders/mesh-gradient.js")
            })
    }

    @Test
    fun androidPrefPairDualCoverAndSeekTimes() {
        for (p in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = main(p)
            assertTrue("$p 成对胶囊无文字 + 双封面 + 去微标签",
                xml.contains("player_pref_duo") && xml.contains("player_sleeve") &&
                    xml.contains("@dimen/player_disc_label") && xml.contains("@dimen/player_combo") &&
                    xml.contains("@drawable/ic_heart_slash_off") &&
                    !xml.contains("android:text=\"模式\"") && !xml.contains("android:text=\"下载\"") &&
                    !xml.contains("android:text=\"喜欢\"") && !xml.contains("android:text=\"不喜欢\""))
            assertTrue("$p 时长默认透明不占位（alpha=0 覆盖 SeekBar 两端）",
                xml.contains("android:id=\"@+id/player_cur\"") && xml.contains("android:alpha=\"0\""))
            val panel = xml.substring(xml.indexOf("player_panel"))
            assertFalse("$p 面板内不含偏好钮", panel.contains("player_fav\"") || panel.contains("player_dislike\""))
        }
        val act = main("java/com/gusi/music/local/ui/PlayerActivity.kt")
        assertTrue("双封面同图绑定 + 拖动显时 + 爱心斜杠图标",
            act.contains("CoverLoader.bindSquare(b.playerSleeve") &&
                act.contains("CoverLoader.bind(b.playerDisc") &&
                act.contains("ic_heart_slash_on") && act.contains("alpha(1f)") && act.contains("alpha(0f)"))
        assertTrue("方形封套加载器（圆角方形、缓存键分离）",
            main("java/com/gusi/music/local/util/CoverLoader.kt").contains("fun bindSquare"))
        assertTrue("爱心斜杠 drawable evenOdd 镂空",
            main("res/drawable/ic_heart_slash_on.xml").contains("evenOdd") &&
                main("res/drawable/ic_heart_slash_off.xml").contains("evenOdd"))
    }

    @Test
    fun versionsBumped() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 52") && gradle.contains("versionName = \"1.0.50\""))
    }
}
