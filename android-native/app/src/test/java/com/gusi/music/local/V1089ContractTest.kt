package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.89 网页 / v1.0.77 Android 第三十四轮：入场流程——删 firstrun 弹窗
 * （主题/语言/地区只在设置）、登录后音乐风格全屏多选（账号级服务端 prefs，
 * 跳过也算 chosen）、风格真接推荐种子+缓存指纹、设置页重开、Android 同步多选
 * （SharedPreferences 按账号存）、下载中心搜索框删装饰放大镜、登录/注册卡
 * 居中限宽限高收身。 */
class V1089ContractTest {
    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    @Test fun r34() {
        val js = root("ui/app/assets/app.js")
        val html = root("ui/app/index.html")
        val css = root("ui/app/assets/app.css")
        // firstrun 弹窗逻辑与 dialog 全删，未登录不再弹
        assertTrue("firstrun dialog 已删", !html.contains("firstrun-dialog"))
        assertTrue("firstrun 逻辑已删", !js.contains("gusi_first_run_done") && !js.contains("firstrun-body"))
        // 登录后风格多选 + 设置重开
        assertTrue("风格多选", js.contains("openStylePicker") && js.contains("选你喜欢的风格"))
        assertTrue("入场查偏好", js.contains("/api/prefs/styles") && js.contains("prefs.chosen"))
        assertTrue("设置音乐风格行", js.contains("音乐风格") && js.contains("paintStyleBtn"))
        assertTrue("12 风格白名单前端", js.contains("'轻音乐'") && js.contains("'国风'"))
        // 下载中心搜索框装饰放大镜已删（搜索按钮保留）
        assertTrue("装饰放大镜已删", !js.contains("dl-hero-ic") && !js.contains("⌕") && !css.contains("dl-hero-ic"))
        // 版本
        assertTrue(root("ui/app/sw.js").contains("gusi-v67"))
        assertTrue(js.contains("网页 v1.0.90"))
        assertTrue("r34 标记", css.contains("GUSI_V1089_R34"))
        assertTrue("登录卡限宽", css.contains(".login-card{width:min(480px,100%)"))
        assertTrue("风格覆盖层样式", css.contains(".style-picker{position:fixed") && css.contains(".style-chip.on"))
        // 服务端 prefs + API + 推荐接线
        val prefs = root("server/src/user/prefs.ts")
        assertTrue("prefs 三态", prefs.contains("getStylePrefs") && prefs.contains("saveStylePrefs") && prefs.contains("STYLE_WHITELIST"))
        assertTrue("prefs per-user 文件", prefs.contains("getUserDirname(userName)") && prefs.contains("prefs.json"))
        val api = root("server/src/web/api.ts")
        assertTrue("prefs 路由", api.contains("/web/api/prefs/styles") && api.contains("hasInvalidStyle"))
        val fy = root("server/src/library/for-you.ts")
        assertTrue("风格接推荐", fy.contains("pickStyleOnline") && fy.contains("getStylePrefs(userName)"))
        assertTrue("缓存风格指纹", fy.contains("styles.join(',')"))
        // Android 同步
        val acc = root("android-native/app/src/main/java/com/gusi/music/local/ui/AccountActivity.kt")
        assertTrue("Android 风格多选", acc.contains("object StylePicker") && acc.contains("选你喜欢的风格"))
        assertTrue("Android 按账号存", acc.contains("style_prefs_chosen_"))
        val quick = root("android-native/app/src/main/java/com/gusi/music/local/ui/QuickLoginActivity.kt")
        assertTrue("Android 登录后多选", quick.contains("StylePicker.showIfNeeded"))
        assertTrue(root("android-native/app/build.gradle.kts").contains("versionName = \"1.0.77\""))
        // 第三十四轮追加：忘记密码邮箱重置全链
        assertTrue("忘记密码入口", html.contains("to-forgot") && html.contains("forgot-form") && html.contains("reset-form"))
        assertTrue("注册邮箱可选", !html.contains("reg-email\" type=\"email\" autocomplete=\"email\" maxlength=\"128\" placeholder=\"you@example.com\" required"))
        assertTrue("重置 token 收进内存", js.contains("resetToken") && js.contains("/reset-password") && js.contains("/forgot"))
        assertTrue("设置绑定邮箱", js.contains("绑定邮箱") && js.contains("/api/account/email"))
        val pr = root("server/src/user/password-reset.ts")
        assertTrue("token 哈希落库", pr.contains("createHash('sha256')") && pr.contains("RESET_TTL_MS") && pr.contains("used_at IS NULL"))
        assertTrue("SMTP env 配置位", pr.contains("GS_SMTP_HOST") && pr.contains("GS_MAIL_CAPTURE_FILE") && pr.contains("mailConfigured"))
        assertTrue("防枚举统一提示", api.contains("若该邮箱已注册") && api.contains("dropUserSessions(name)"))
        assertTrue("未配置诚实提示", api.contains("邮件服务尚未配置"))
        val reg = root("server/src/user/register.ts")
        assertTrue("邮箱可选+补绑", reg.contains("bindUserEmail") && reg.contains("findUserByEmail"))
    }
}
