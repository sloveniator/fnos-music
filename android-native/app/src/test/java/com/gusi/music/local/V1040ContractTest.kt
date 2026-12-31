package com.gusi.music.local

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** v1.0.42：首页每日哲学名言、1000 条网页端名言库与统一云端域名契约。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1040ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)
    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    @Test
    fun quoteDatasetHasExactly1000UniqueAttributedEntries() {
        val raw = root("data/quotes.json")
        assertTrue("名言库存在且记录 1000 条", raw.contains("\"count\": 1000"))
        val ids = Regex("\"id\": \"q\\d{4}\"").findAll(raw).map { it.value }.toList()
        val texts = Regex("\"text\": \"([^\"]+)\"").findAll(raw).map { it.groupValues[1] }.toList()
        assertEquals("名言 ID 恰好 1000 个且唯一", 1000, ids.distinct().size)
        assertEquals("名言正文恰好 1000 条且无重复", 1000, texts.distinct().size)
        assertTrue("字段完整（作者/出处/流派/标签）",
            raw.contains("\"author\":") && raw.contains("\"source\":") &&
                raw.contains("\"school\":") && raw.contains("\"tags\":"))
        assertTrue("抓取脚本可复现并校验 1000 条", root("tools/scrape-quotes.mjs")
            .contains("TARGET = 1000") && root("tools/scrape-quotes.mjs").contains("data/quotes.json"))
    }

    @Test
    fun webServesPublicDailyQuoteApiAndHomeCard() {
        val admin = root("server/src/admin/admin.ts")
        val quotes = root("server/src/quotes/index.ts")
        assertTrue("服务端挂载免登录名言公共接口", admin.contains("handleQuotesRequest") &&
            admin.contains("p.startsWith('/api/quotes')"))
        assertTrue("每日名言按东八区日期确定性选择", quotes.contains("shanghaiDateKey") &&
            quotes.contains("dailyQuote") && quotes.contains("fnv1a"))
        assertTrue("提供随机/分页/元信息接口", quotes.contains("rest === 'daily'") &&
            quotes.contains("rest === 'random'") && quotes.contains("rest === 'meta'") &&
            quotes.contains("queryQuotes("))
        val web = root("ui/app/assets/app.js")
        assertTrue("网页首页拉取并显示当日名言", web.contains("'/api/quotes/daily'") &&
            web.contains("daily-quote"))
        assertTrue("Docker 镜像内置名言库并配置路径", root("Dockerfile")
            .contains("COPY data/quotes.json") && root("Dockerfile").contains("GS_QUOTES_FILE=/app/data/quotes.json"))
    }

    @Test
    fun homeReplacesBrandWithRemoteDailyQuote() {
        val home = read("res/layout/fragment_home.xml")
        val top = home.substring(home.indexOf("顶部两端对齐"), home.indexOf("4 个入口卡片"))
        assertFalse("首页顶栏移除「古四音乐」文字及前置图标",
            top.contains("home_brand_mark") || top.contains("home_brand_text") || top.contains("古四音乐"))
        assertTrue("顶栏下方改为全宽每日名言内容位且字号放大", top.contains("@+id/home_quote_box") &&
            top.contains("@+id/home_quote_text") && top.contains("@+id/home_quote_author") &&
            top.contains("@dimen/text_home_quote") && top.contains("bg_home_quote"))
        val frag = read("java/com/gusi/music/local/ui/HomeFragment.kt")
        assertTrue("首页从网页端拉取当日名言并缓存", frag.contains("CloudApi.dailyQuote()") &&
            frag.contains("gusi_daily_quote") && frag.contains("b.homeQuoteText.text = q.text"))
    }

    @Test
    fun unifiedCloudDomainForFutureAccountAndBackup() {
        val api = read("java/com/gusi/music/local/cloud/CloudApi.kt")
        assertTrue("云端统一域名为 music.slceleto.eu.org", api.contains("BASE_URL = \"https://music.slceleto.eu.org\""))
        assertTrue("注释声明后续登录/备份/设置共用该域名", api.contains("账号登录") &&
            api.contains("云端记录备份") && api.contains("BASE_URL"))
        assertTrue("名言接口复用统一域名", api.contains("\"/api/quotes/daily\"") &&
            api.contains(BASE_URL_CONST))
        // 业务页面不得散落写死云端域名
        val uiFiles = File("src/main/java/com/gusi/music/local/ui").listFiles { f -> f.extension == "kt" }
            ?: emptyArray()
        for (f in uiFiles) {
            assertFalse("${f.name} 应通过 CloudApi 访问云端而非硬编码域名",
                f.readText(Charsets.UTF_8).contains("https://music.slceleto.eu.org"))
        }
    }

    @Test
    fun versionIncrementedTo1040() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.42（code 42）",
            gradle.contains("versionCode = 44") && gradle.contains("versionName = \"1.0.43\""))
        assertTrue("关于弹窗同步 1.0.42",
            read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains(".setMessage(\"古四音乐 v1.0.43\")"))
        assertTrue("发布脚本同步 1.0.42",
            File("../tools/build-release-signed.bat").readText(Charsets.UTF_8)
                .contains("gusi-music-local-1.0.43-release.apk"))
    }

    private companion object {
        const val BASE_URL_CONST = "BASE_URL"
    }
}
