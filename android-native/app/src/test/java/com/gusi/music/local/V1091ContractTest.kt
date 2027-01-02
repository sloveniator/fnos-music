package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.91 网页 / v1.0.78 Android 第三十五轮：风格标签中心环绕离散+各风格
 * 动效、SMTP 配置移管理员后台（服务端文件存/密码不回显/env 兜底/测试发送）、
 * 注册登录页一屏不滑动。 */
class V1091ContractTest {
    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    @Test fun r35() {
        val js = root("ui/app/assets/app.js")
        val css = root("ui/app/assets/app.css")
        assertTrue("离散轨道坐标", js.contains("ORBIT") && js.contains("style-center") && js.contains("fx-rock"))
        assertTrue("各风格动效", css.contains("fx-hiphop") && css.contains("fx-guofeng") && css.contains("fx-light") && css.contains("style-spread"))
        assertTrue("r35 标记", css.contains("GUSI_V1091_R35"))
        assertTrue("注册一屏紧凑", css.contains(".login-card input{padding:9px 12px;min-height:40px"))
        assertTrue(root("ui/app/sw.js").contains("gusi-v68"))
        assertTrue(js.contains("网页 v1.0.91"))
        // SMTP 后台
        val pr = root("server/src/user/password-reset.ts")
        assertTrue("SMTP 服务端文件存", pr.contains("smtp-settings.json") && pr.contains("saveSmtpConfig") && pr.contains("sendTestMail"))
        assertTrue("env 兜底", pr.contains("GS_SMTP_HOST") && pr.contains("source: hasFile ? 'admin'"))
        val adm = root("server/src/admin/library.ts")
        assertTrue("后台 SMTP 接口", adm.contains("/admin/api/library/smtp") && adm.contains("hasPass"))
        val adminHtml = root("ui/dist/index.html")
        assertTrue("后台 SMTP 页", adminHtml.contains("tab-mail") && adminHtml.contains("smtp-host") && adminHtml.contains("btn-smtp-test"))
        val adminJs = root("ui/dist/assets/admin.js")
        assertTrue("后台 SMTP 逻辑", adminJs.contains("loadSmtp") && adminJs.contains("/admin/api/library/smtp/test"))
        // 普通设置不出现 SMTP
        assertTrue("设置无 SMTP", !js.contains("smtp-host"))
        // Android 离散同步
        val acc = root("android-native/app/src/main/java/com/gusi/music/local/ui/AccountActivity.kt")
        assertTrue("Android 环绕离散", acc.contains("orbitPos") && acc.contains("ObjectAnimator"))
        assertTrue(root("android-native/app/build.gradle.kts").contains("versionName = \"1.0.78\""))
    }
}
