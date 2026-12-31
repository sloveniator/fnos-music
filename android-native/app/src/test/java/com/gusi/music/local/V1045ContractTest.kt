package com.gusi.music.local

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer

/** v1.0.44：磨玻璃 + 科技 UI 新 logo 在网页端与 Android 端统一落地契约。 */
class V1045ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)
    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    private fun res(path: String): File = File("src/main/res/$path")

    private fun pngSize(file: File): Pair<Int, Int> {
        val bytes = file.readBytes()
        val buf = ByteBuffer.wrap(bytes, 16, 8)
        return buf.int to buf.int
    }

    @Test
    fun versionIncrementedTo1044() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.44（code 45）",
            gradle.contains("versionCode = 45") && gradle.contains("versionName = \"1.0.44\""))
        assertTrue("关于弹窗同步 1.0.44",
            read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains(".setMessage(\"古四音乐 v1.0.44\")"))
        assertTrue("发布脚本同步 1.0.44 并生成分发清单",
            root("android-native/tools/build-release-signed.bat").contains("gusi-music-local-1.0.44-release.apk"))
        assertTrue("README 同步 1.0.44", root("android-native/README.md").contains("v1.0.44"))
    }

    @Test
    fun webIconsReplacedWithRenderedLogo() {
        val assets = File("../../ui/app/assets")
        listOf("icon.png" to 144, "icon-192.png" to 192, "icon-512.png" to 512).forEach { (name, size) ->
            val f = File(assets, name)
            assertTrue("$name 存在", f.exists())
            assertEquals("$name 尺寸 $size", size to size, pngSize(f))
        }
        assertEquals("后台图标尺寸 144", 144 to 144, pngSize(File("../../ui/dist/assets/icon.png")))
        val index = File("../../ui/app/index.html").readText(Charsets.UTF_8)
        assertTrue("网页 favicon 与登录/侧栏品牌位引用 assets/icon.png",
            index.contains("rel=\"icon\" href=\"assets/icon.png\"") &&
                index.contains("class=\"brand\"><img src=\"assets/icon.png\""))
        val manifest = File("../../ui/app/manifest.json").readText(Charsets.UTF_8)
        assertTrue("PWA 图标清单指向 192/512",
            manifest.contains("assets/icon-192.png") && manifest.contains("assets/icon-512.png"))
        val sw = File("../../ui/app/sw.js").readText(Charsets.UTF_8)
        assertTrue("Service Worker 缓存版本递增并预缓存新图标",
            sw.contains("gusi-v25") && sw.contains("./assets/icon.png"))
        val render = root("tools/render-logo-v1045.mjs")
        assertTrue("渲染脚本可复现 logo 母版",
            render.contains("--write") && render.contains("LOGO.fg") && render.contains("clipRound"))
    }

    @Test
    fun androidAdaptiveAndLegacyIconsUpdated() {
        listOf("ic_launcher.xml", "ic_launcher_round.xml").forEach { name ->
            val xml = read("res/mipmap-anydpi-v26/$name")
            assertTrue("$name 使用新 background/foreground 位图层",
                xml.contains("@mipmap/ic_launcher_background") && xml.contains("@mipmap/ic_launcher_foreground"))
        }
        assertFalse("旧金色古钱前景矢量已移除", res("drawable/ic_launcher_foreground.xml").exists())
        val densities = listOf("mdpi" to 1.0, "hdpi" to 1.5, "xhdpi" to 2.0, "xxhdpi" to 3.0, "xxxhdpi" to 4.0)
        densities.forEach { (d, k) ->
            val legacy = (48 * k).toInt()
            val layer = (108 * k).toInt()
            assertEquals("mipmap-$d/ic_launcher 尺寸", legacy to legacy, pngSize(res("mipmap-$d/ic_launcher.png")))
            assertEquals("mipmap-$d/ic_launcher_round 尺寸", legacy to legacy, pngSize(res("mipmap-$d/ic_launcher_round.png")))
            assertEquals("mipmap-$d/ic_launcher_foreground 尺寸", layer to layer, pngSize(res("mipmap-$d/ic_launcher_foreground.png")))
            assertEquals("mipmap-$d/ic_launcher_background 尺寸", layer to layer, pngSize(res("mipmap-$d/ic_launcher_background.png")))
        }
        listOf("values/colors.xml", "values-notnight/colors.xml").forEach { p ->
            assertTrue("$p 启动图标底色对齐磨玻璃深空底",
                read("res/$p").contains("ic_launcher_background\">#FF070B18<"))
        }
        val mark = res("drawable/ic_brand_mark.xml").readText(Charsets.UTF_8)
        assertTrue("单色品牌标记改为新双音符语义",
            mark.contains("M9.3,4.6") && mark.contains("M10.1,17.1") && !mark.contains("M12,3v10.55"))
        assertTrue("登录页沿用单色标记；Android 清单仍指向新自适应图标",
            read("res/layout/activity_quick_login.xml").contains("@drawable/ic_brand_mark") &&
                read("AndroidManifest.xml").contains("android:icon=\"@mipmap/ic_launcher\"") &&
                read("AndroidManifest.xml").contains("android:roundIcon=\"@mipmap/ic_launcher_round\""))
    }
}
