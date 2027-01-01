package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** v1.0.36：Atlassian 8px 间距体系 + Material 3 分层/排版 + 多皮肤切换契约。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1030ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)
    private fun web(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    @Test
    fun webEntriesUseAtlassianSpacingAndMaterialTypography() {
        val files = listOf(
            "ui/app/assets/app.css", "ui/dist/assets/admin.css", "ui/share/share.css"
        )
        for (path in files) {
            val css = web(path)
            for (token in listOf("--space-100: 8px", "--space-200: 16px", "--space-300: 24px",
                    "--space-400: 32px", "--type-title", "--type-body", "--type-label",
                    "--md-primary", "--md-on-surface", "--md-outline-variant")) {
                assertTrue("$path 缺少间距/排版/表面令牌 $token", css.contains(token))
            }
            assertTrue("$path 保留浅/深色自动切换", css.contains("@media (prefers-color-scheme: dark)"))
            for (skin in listOf("green", "red", "blue", "pink", "obsidian", "violet", "ice")) {
                assertTrue("$path 缺少皮肤 $skin", css.contains("[data-skin=\"$skin\"]"))
            }
        }
        val app = web("ui/app/assets/app.css")
        assertTrue("正文与次级文字使用语义令牌", app.contains("color: var(--md-on-surface-variant)"))
        assertTrue("榜单副标题不再写死半透明白", app.contains(".bs { font-size: var(--type-label); color: var(--md-on-surface-variant);"))
        assertTrue("搜索框与下载输入不再写死深底", app.contains(".search-box input, .dialog-box input, .soda-form textarea {"))
        assertTrue("播放键使用品牌主色与 on-primary", app.contains("color: var(--md-on-primary); background: var(--md-primary);"))
    }

    @Test
    fun webSkinSelectionIsInSettingsAndPersistedAcrossEntries() {
        val js = web("ui/app/assets/app.js")
        assertTrue("设置页提供皮肤选择", js.contains("外观与皮肤") && js.contains("skin-swatches"))
        assertTrue("皮肤持久化键统一", js.contains("localStorage.setItem('gusi_skin', valid)"))
        assertTrue("八套霓虹皮肤可选（v1.0.63 与 Android 同步）", js.contains("id: 'neon'") && js.contains("id: 'green'") &&
            js.contains("id: 'red'") && js.contains("id: 'blue'") && js.contains("id: 'pink'") &&
            js.contains("id: 'obsidian'") && js.contains("id: 'violet'") && js.contains("id: 'ice'"))
        assertTrue("管理后台同步皮肤", web("ui/dist/assets/admin.js").contains("localStorage.getItem('gusi_skin')"))
        assertTrue("分享页同步皮肤", web("ui/share/share.js").contains("localStorage.getItem('gusi_skin')"))
    }

    @Test
    fun androidAccentUsesSkinThemeAttributes() {
        val themes = read("res/values/themes.xml")
        for (attr in listOf("gusiAccent", "gusiAccent2", "gusiAccentSoft", "gusiRowSelected",
                "gusiHeroStart", "gusiFxChipOn", "gusiFxLine", "gusiFxThumbRing")) {
            assertTrue("主题缺少属性 $attr", themes.contains("<attr name=\"$attr\" format=\"color\" />"))
        }
        for (skin in listOf("SkinKlein", "SkinBurgundy", "SkinMint", "SkinCoral", "SkinAurora")) {
            assertTrue("缺少皮肤主题 $skin", themes.contains("Theme.GusiMusicLocal.$skin"))
        }
        val res = File("src/main/res")
        val legal = setOf("values/colors.xml", "values-notnight/colors.xml", "values/themes.xml")
        for (xml in res.walkTopDown().filter { it.extension == "xml" }) {
            val rel = xml.relativeTo(res).path.replace('\\', '/')
            if (rel in legal) continue
            val text = xml.readText(Charsets.UTF_8)
            assertFalse("$rel 不得再硬编码 @color/accent", text.contains("@color/accent"))
        }
        val ui = File("src/main/java/com/gusi/music/local/ui")
        val activities = ui.listFiles { f -> f.name.endsWith("Activity.kt") }?.toList().orEmpty()
        assertTrue("存在 Activity 列表", activities.isNotEmpty())
        for (activity in activities) {
            assertTrue("${activity.name} 需在 onCreate 前应用皮肤", activity.readText(Charsets.UTF_8).contains("Skin.apply(this)"))
        }
    }

    @Test
    fun androidSettingsExposesSkinOptionsAndTypographyHierarchy() {
        val settings = read("java/com/gusi/music/local/ui/SettingsFragment.kt")
        assertTrue("设置页出现外观与皮肤卡片", settings.contains("\"外观与皮肤\""))
        assertTrue("设置页使用皮肤色块单选", settings.contains("Skin.OPTIONS.chunked(3)") && settings.contains("Skin.select(opt.id)"))
        assertTrue("切换后即时重建界面", settings.contains("requireActivity().recreate()"))
        assertTrue("设置页使用兼容行高令牌", settings.contains("TextViewCompat.setLineHeight(this, resources.getDimensionPixelSize(R.dimen.line_row))"))
        assertTrue("设置页使用 8px 基线空间令牌", settings.contains("R.dimen.space_100") && settings.contains("R.dimen.space_200"))
        assertTrue("皮肤调色板图标存在", File("src/main/res/drawable/ic_set_palette.xml").exists())
        val dimens = read("res/values/dimens.xml")
        assertTrue("8px 基线空间令牌", dimens.contains("<dimen name=\"space_100\">8dp</dimen>") &&
            dimens.contains("<dimen name=\"space_200\">16dp</dimen>"))
        assertTrue("Material 排版行高令牌", dimens.contains("<dimen name=\"line_page\">28sp</dimen>") &&
            dimens.contains("<dimen name=\"line_row\">20sp</dimen>"))
        assertTrue("Skin.kt 动态解析主题属性", read("java/com/gusi/music/local/ui/Skin.kt").contains("R.attr.gusiAccent"))
    }

    @Test
    fun versionIncrementedTo1030() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.42（code 40）",
            gradle.contains("versionCode = 54") && gradle.contains("versionName = \"1.0.50\""))
        assertTrue("关于弹窗同步 1.0.42",
            read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains(".setMessage(\"古四音乐 v1.0.51\")"))
        assertTrue("发布脚本同步 1.0.42",
            File("../tools/build-release-signed.bat").readText(Charsets.UTF_8).contains("gusi-music-local-1.0.51-release.apk"))
    }
}
