package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.50 网页端交互契约：骨架屏、头像菜单、喜欢位置、音效面板与后台一键导入全部。 */
class V1046ContractTest {

    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    @Test
    fun settingsIconAndAccountMenuContract() {
        val index = root("ui/app/index.html")
        val js = root("ui/app/assets/app.js")
        val css = root("ui/app/assets/app.css")
        assertTrue("设置导航使用标准齿轮图标，不再使用太阳射线",
            index.contains("data-nav=\"settings\"") &&
                index.contains("M19.4 15a1.65 1.65 0 0 0 .33 1.82") &&
                !index.contains("M12 2.5v3.2M12 18.3v3.2"))
        assertFalse("侧栏不再存在独立退出按钮 #logout", index.contains("id=\"logout\""))
        assertTrue("侧栏账号区为头像+名称按钮，并带账号菜单",
            index.contains("id=\"user-chip\"") && index.contains("id=\"user-av\"") &&
                index.contains("id=\"user-menu\"") && index.contains("id=\"um-logout\"") &&
                index.contains("退出登录"))
        assertTrue("账号菜单支持点击/右击打开与设置/退出项",
            js.contains("function openUserMenu") && js.contains("function setupUserMenu") &&
                js.contains("contextmenu") && js.contains("function avatarInitial"))
        assertTrue("设置页不再生成独立退出登录按钮",
            !js.contains("acctGrid.appendChild(el('span', 'set-k', '退出登录'))") &&
                js.contains("退出登录入口已统一收进侧栏头像菜单"))
        assertTrue("头像与菜单样式写入 GUSI_V1046",
            css.contains("GUSI_V1046_BEGIN") && css.contains(".user-chip") && css.contains(".user-menu"))
    }

    @Test
    fun likeButtonsPlacedLeftOfPlayMode() {
        val index = root("ui/app/index.html")
        val ctrls = index.substring(index.indexOf("<div class=\"ctrls\">"), index.indexOf("</div>", index.indexOf("<div class=\"ctrls\">")))
        assertTrue("底栏喜欢键移入 .ctrls 且位于播放模式键之前",
            ctrls.contains("id=\"np-love\"") && ctrls.contains("id=\"btn-mode\"") &&
                ctrls.indexOf("id=\"np-love\"") < ctrls.indexOf("id=\"btn-mode\""))
        val lfPanel = index.substring(index.indexOf("<div class=\"lf-panel\">"), index.indexOf("id=\"lf-vol\""))
        // v1.0.57：喜欢/不喜欢为唱片周边独立悬浮钮（面板外）；面板经典三段：曲目行→波形进度→传输行
        assertTrue("全屏喜欢/不喜欢独立悬浮钮在面板外、进度与传输行在面板内",
            index.indexOf("id=\"lf-dislike\"") < index.indexOf("<div class=\"lf-panel\">") &&
                index.indexOf("id=\"lf-love\"") < index.indexOf("<div class=\"lf-panel\">") &&
                !lfPanel.contains("id=\"lf-love\"") && lfPanel.contains("id=\"lf-mode\"") &&
                lfPanel.indexOf("id=\"lf-seek\"") < lfPanel.indexOf("id=\"lf-mode\"") &&
                lfPanel.indexOf("id=\"lf-seek\"") < lfPanel.indexOf("id=\"lf-mode\"") &&
                lfPanel.indexOf("id=\"lf-prev\"") < lfPanel.indexOf("id=\"lf-play\"") &&
                lfPanel.indexOf("id=\"lf-play\"") < lfPanel.indexOf("id=\"lf-next\""))
        assertTrue("下载键仍在曲目信息区 / 全屏右上角动作区",
            index.indexOf("id=\"np-download\"") < index.indexOf("<div class=\"center\">") &&
                index.contains("<span class=\"lf-acts\">") &&
                index.substring(index.indexOf("<span class=\"lf-acts\">"), index.indexOf("</span>", index.indexOf("<span class=\"lf-acts\">"))).contains("id=\"lf-download\""))
    }

    @Test
    fun audioEffectsAndSkeletonContract() {
        val index = root("ui/app/index.html")
        val js = root("ui/app/assets/app.js")
        val css = root("ui/app/assets/app.css")
        assertTrue("音效入口在设置页（播放界面无音效钮 v1.0.59），共用音效面板",
            !index.contains("id=\"btn-sfx\"") && !index.contains("id=\"lf-sfx\"") &&
                js.contains("set-sfx-open") &&
                index.contains("id=\"sfx-panel\"") && index.contains("id=\"sfx-presets\"") &&
                index.contains("id=\"sfx-bands\"") && index.contains("id=\"sfx-on\""))
        assertTrue("Web Audio 5 段均衡器与预设实现",
            js.contains("createMediaElementSource") && js.contains("SFX_PRESETS") &&
                js.contains("SFX_BANDS") && js.contains("gusi_sfx") && js.contains("BiquadFilter") &&
                js.contains("audioFx"))
        assertTrue("骨架屏重绘为带音符/扫光/信息条的卡片骨架",
            js.contains("sk-grid") && js.contains("sk-note") && js.contains("sk-meta") &&
                js.contains("正在加载平台歌单") &&
                css.contains(".sk-grid .sk-card") && css.contains("@keyframes sk-sweep"))
        assertTrue("音效面板与骨架屏样式完整",
            css.contains(".sfx-panel") && css.contains(".sfx-preset") && css.contains(".sk-note"))
    }

    @Test
    fun adminImportAllAndCacheVersionContract() {
        val adminHtml = root("ui/dist/index.html")
        val adminJs = root("ui/dist/assets/admin.js")
        assertTrue("后台音源页提供「一键导入全部」按钮",
            adminHtml.contains("id=\"btn-reg-import-all\"") && adminHtml.contains("一键导入全部"))
        assertTrue("一键导入全部调用批量入库接口并刷新列表",
            adminJs.contains("btn-reg-import-all") && adminJs.contains("source-registries/apply") &&
                adminJs.contains("enable: true"))
        val sw = root("ui/app/sw.js")
        assertTrue("Service Worker 缓存版本递增至 gusi-v40", sw.contains("gusi-v40"))
    }
}
