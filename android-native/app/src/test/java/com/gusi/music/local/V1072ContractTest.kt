package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * v1.0.71 网页 / v1.0.61 Android 第十六轮：播放界面去文字+拉间距、
 * 后台管理按钮重设计（齿轮+文字胶囊）+仅管理员可见。
 */
class V1072ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun main(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun playerNoLabelsRoomier() {
        val html = root("ui/app/index.html")
        assertTrue("全屏底部行无文字标签",
            !html.contains("<span>音量</span>") && !html.contains("<span>加入歌单</span>") &&
                !html.contains("<span>分享</span>"))
        assertTrue("aria 保留", html.contains("aria-label=\"加入歌单\""))
        val css = root("ui/app/assets/app.css")
        assertTrue("控制行/行间间距拉大",
            css.contains("GUSI_V1071_R16") && css.contains(".lf-transport{gap:28px}") &&
                css.contains("lf-borderless{gap:20px"))
        for (layout in listOf("res/layout/activity_player.xml", "res/layout-land/activity_player.xml")) {
            val xml = main(layout)
            assertTrue("Android 底部行无文字标签 $layout",
                !xml.contains("android:text=\"加入歌单\"") && !xml.contains("android:text=\"音量\""))
            assertTrue("Android 控制行间距拉大 $layout", xml.contains("layout_marginStart=\"11dp\""))
        }
    }

    @Test
    fun adminEntryRedesignAdminOnly() {
        val html = root("ui/app/index.html")
        assertTrue("齿轮+后台管理胶囊", html.contains("class=\"admin-entry\"") && html.contains("<span>后台管理</span>"))
        assertTrue("默认隐藏", html.contains("data-admin-entry hidden"))
        val js = root("ui/app/assets/app.js")
        assertTrue("仅管理员账户放出入口",
            js.contains("isAdminAccount") && js.contains("applyAdminEntry"))
        val admin = root("server/src/admin/admin.ts")
        assertTrue("服务端后台口令锁", admin.contains("GS_ADMIN_PASSWORD") && admin.contains("401"))
    }

    @Test
    fun versions() {
        assertTrue("SW 缓存 gusi-v48", root("ui/app/sw.js").contains("gusi-v48"))
        assertTrue("网页 v1.0.71", root("ui/app/assets/app.js").contains("网页 v1.0.71"))
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue(gradle.contains("versionCode = 62") && gradle.contains("versionName = \"1.0.61\""))
    }
}
