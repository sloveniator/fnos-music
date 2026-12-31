package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** v1.0.36：首页顶栏锚点、在线音乐字号层级、歌单操作按钮与多选胶囊契约。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1028ContractTest {

    private fun layout(name: String): String = File("src/main/res/layout/$name").readText(Charsets.UTF_8)

    @Test
    fun homeTopBarHasLeadingSettingsAndTrailingAccount() {
        val home = layout("fragment_home.xml")
        val top = home.substring(home.indexOf("顶部两端对齐"), home.indexOf("4 个入口卡片"))
        assertTrue("首页顶栏改为两端分布而非右对齐", top.contains("android:gravity=\"center_vertical\""))
        assertFalse("首页顶栏不得仅右对齐", top.contains("center_vertical|end"))
        val settings = top.indexOf("@+id/home_settings")
        val quote = top.indexOf("@+id/home_quote_box")
        val search = top.indexOf("@+id/home_search")
        val account = top.indexOf("@+id/home_account")
        assertTrue("左上角为设置入口", settings >= 0 && settings < search)
        assertTrue("品牌与图标已移除，每日名言在顶栏下方独立全宽卡片", quote >= 0 && quote > account &&
            !top.contains("home_brand_mark") && !top.contains("home_brand_text") &&
            !top.contains("古四音乐") && top.contains("@+id/home_quote_text") &&
            top.contains("@+id/home_quote_author") && top.contains("@dimen/text_home_quote") &&
            top.contains("bg_home_quote"))
        assertTrue("右上角原设置位为登录入口", search >= 0 && search < account)
    }

    @Test
    fun onlineTypographyUsesSharedDimensionTokens() {
        val online = layout("fragment_online.xml")
        assertFalse("在线页不得硬编码裸 sp 字号", Regex("""android:textSize="\d+(?:\.\d+)?sp"""").containsMatchIn(online))
        val search = online.substring(online.indexOf("@+id/online_query"), online.indexOf("@+id/online_search\""))
        assertTrue("搜索框显式使用正文令牌而非系统默认 16sp", search.contains("android:textSize=\"@dimen/text_row\""))
        assertTrue("页面标题使用 text_page", online.contains("android:textSize=\"@dimen/text_page\""))
        assertTrue("分区标题使用 text_section", online.contains("android:textSize=\"@dimen/text_section\""))
        assertTrue("辅助文字使用 text_sub", online.contains("android:textSize=\"@dimen/text_sub\""))
        val card = layout("item_collection.xml")
        assertFalse("歌单卡片不得硬编码字号", Regex("""android:textSize="\d+(?:\.\d+)?sp"""").containsMatchIn(card))
        assertTrue("歌单卡片使用统一字号令牌",
            card.contains("@dimen/text_row") && card.contains("@dimen/text_sub"))
        val frag = File("src/main/java/com/gusi/music/local/ui/OnlineFragment.kt").readText(Charsets.UTF_8)
        assertTrue("平台/类型 chip 以显式 PX 单位解析字号令牌",
            frag.contains("setTextSize(TypedValue.COMPLEX_UNIT_PX, resources.getDimension(R.dimen.text_row))"))
        assertFalse("不得把 px 数值当 sp 传给 setTextSize",
            Regex("""textSize = resources\.getDimension""").containsMatchIn(frag))
        assertFalse("chip 不得残留裸字号", Regex("""textSize = \d+f""").containsMatchIn(frag))
    }

    @Test
    fun onlineActionButtonsAreSingleLineAndFullyVisible() {
        val online = layout("fragment_online.xml")
        val actions = online.substring(online.indexOf("@+id/online_result_actions"),
            online.indexOf("@+id/online_select_bar"))
        for (id in listOf("online_play_all", "online_download_all", "online_fav_collection")) {
            val start = actions.indexOf("@+id/$id")
            assertTrue("缺少按钮 $id", start >= 0)
            val block = actions.substring(start, actions.indexOf("/>", start))
            assertTrue("$id 单行显示", block.contains("android:singleLine=\"true\""))
            assertTrue("$id 去除默认水平 inset", block.contains("android:insetLeft=\"0dp\"") && block.contains("android:insetRight=\"0dp\""))
            assertTrue("$id 使用统一字号令牌", block.contains("android:textSize=\"@dimen/text_row\""))
            assertFalse("$id 不使用符号前缀", Regex("""android:text="[▶↓☆★]""").containsMatchIn(block))
        }
        assertTrue("收藏按钮动态文案同步去符号",
            File("src/main/java/com/gusi/music/local/ui/OnlineFragment.kt").readText(Charsets.UTF_8)
                .contains("\"已收藏\" else \"收藏歌单\""))
    }

    @Test
    fun multiSelectUsesPillStyleConsistentWithActions() {
        val online = layout("fragment_online.xml")
        val select = online.substring(online.indexOf("@+id/online_select\""), online.indexOf("@+id/online_result_back"))
        assertTrue("多选按钮使用胶囊材质", select.contains("android:background=\"@drawable/bg_chip\""))
        assertFalse("多选按钮不得复用音效面板 chip", select.contains("bg_fx_chip"))
        assertTrue("多选按钮高度与全选一致", select.contains("android:layout_height=\"36dp\""))
        assertTrue("多选按钮使用统一字号令牌", select.contains("android:textSize=\"@dimen/text_row\""))
        val bar = online.substring(online.indexOf("@+id/online_select_bar"), online.indexOf("@+id/online_batch_bar"))
        assertTrue("全选按钮使用同一胶囊材质", bar.contains("@drawable/bg_chip"))
        assertFalse("选择栏不得复用音效面板 chip", bar.contains("bg_fx_chip"))
    }

    @Test
    fun versionIncrementedTo1028() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.42（code 40）",
            gradle.contains("versionCode = 45") && gradle.contains("versionName = \"1.0.44\""))
        assertTrue("关于弹窗同步 1.0.42",
            File("src/main/java/com/gusi/music/local/ui/SettingsFragment.kt").readText(Charsets.UTF_8)
                .contains(".setMessage(\"古四音乐 v1.0.44\")"))
    }
}
