package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** v1.0.42：设置中心账号概览卡片与首页左上设置 / 右上登录排布契约。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1038ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun settingsAccountCardUsesStructuredOverview() {
        val settings = read("java/com/gusi/music/local/ui/SettingsFragment.kt")
        assertTrue("账号概览卡片方法存在", settings.contains("private fun accountOverviewCard("))
        assertTrue("卡片标题与身份状态", settings.contains("\"账号与个性化\"") &&
            settings.contains("\"已登录\"") && settings.contains("\"本地访客\"") &&
            settings.contains("R.drawable.bg_chip"))
        assertTrue("三列等宽统计分组", settings.contains("listOf(\"喜欢\" to liked, \"不喜欢\" to disliked, \"偏好标签\" to tags)") &&
            settings.contains("LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)"))
        assertTrue("统计数字使用页面标题字号令牌而非裸 sp", settings.contains("textSize = TEXT_PAGE") &&
            !Regex("""textSize = \d+f""").containsMatchIn(settings))
        assertTrue("登录管理入口保留且副标题精简",
            settings.contains("\"账号登录与偏好管理\"") &&
                settings.contains("\"管理账号、标签与个性化推送\"") &&
                settings.contains("AccountActivity::class.java"))
        assertFalse("不得再使用单行拼接的旧账号信息", settings.contains(" · 喜欢 \${"))
    }

    @Test
    fun homeTopBarPlacesSettingsLeftAndLoginRight() {
        val home = read("res/layout/fragment_home.xml")
        val top = home.substring(home.indexOf("顶部两端对齐"), home.indexOf("4 个入口卡片"))
        val settings = top.indexOf("@+id/home_settings")
        val quote = top.indexOf("@+id/home_quote_box")
        val search = top.indexOf("@+id/home_search")
        val account = top.indexOf("@+id/home_account")
        assertTrue("左上设置、右上搜索与登录，下方全宽每日名言卡",
            settings in 0 until search && search in 0 until account && account in 0 until quote)
        assertFalse("首页顶栏不得保留古四音乐品牌文字与图标",
            top.contains("home_brand_mark") || top.contains("home_brand_text") || top.contains("古四音乐"))
        assertTrue("设置按钮语义与图标",
            top.contains("android:contentDescription=\"设置\"") && top.contains("android:src=\"@drawable/ic_nav_settings\""))
        assertTrue("登录按钮语义与图标",
            top.contains("android:contentDescription=\"登录\"") && top.contains("android:src=\"@drawable/ic_set_account\""))
        val frag = read("java/com/gusi/music/local/ui/HomeFragment.kt")
        assertTrue("设置入口跳转设置页", frag.contains("b.homeSettings.setOnClickListener") &&
            frag.contains("showTab(\"settings\")"))
        assertTrue("登录入口跳转简洁登录页", frag.contains("b.homeAccount.setOnClickListener") &&
            frag.contains("QuickLoginActivity::class.java"))
        assertTrue("三按钮接入弹簧微交互", frag.contains("Motion.springTap(it)") &&
            frag.contains("listOf(b.homeSettings, b.homeSearch, b.homeAccount)"))
    }

    @Test
    fun versionIncrementedTo1038() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.42（code 40）",
            gradle.contains("versionCode = 45") && gradle.contains("versionName = \"1.0.44\""))
        assertTrue("关于弹窗同步 1.0.42",
            read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains(".setMessage(\"古四音乐 v1.0.44\")"))
        assertTrue("发布脚本同步 1.0.42",
            File("../tools/build-release-signed.bat").readText(Charsets.UTF_8)
                .contains("gusi-music-local-1.0.44-release.apk"))
    }
}
