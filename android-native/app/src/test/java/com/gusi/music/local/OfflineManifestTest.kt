package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** 能力契约断言：联网权限仅用于在线音乐/FM/第三方源/WebDAV；主界面保持原生，WebView 仅作 JS 源沙箱。 */
class OfflineManifestTest {

    @Test
    fun manifestDeclaresNetworkAndLocalAudioPermissions() {
        val manifest = File("src/main/AndroidManifest.xml").readText()
        assertTrue("在线音乐/FM/WebDAV 需要 INTERNET", manifest.contains("android.permission.INTERNET"))
        assertTrue(manifest.contains("android.permission.ACCESS_NETWORK_STATE"))
        assertTrue(manifest.contains("android.permission.READ_MEDIA_AUDIO"))
        assertTrue(manifest.contains("android:name=\".playback.PlaybackService\""))
        assertTrue(manifest.contains("android:name=\".ui.WebDavActivity\""))
    }

    @Test
    fun webViewIsConfinedToThirdPartyJsSandbox() {
        val src = File("src/main/java")
        val files = src.walkTopDown().filter { it.isFile && it.extension == "kt" }.toList()
        assertTrue("应存在原生 Kotlin 源码", files.size > 20)
        files.filter { it.name != "JsSourceRuntime.kt" }.forEach { f ->
            val code = f.readText().lines()
                .filterNot { line ->
                    val t = line.trim()
                    t.startsWith("*") || t.startsWith("//") || t.startsWith("/**") || t.startsWith("*/")
                }
                .joinToString("\n")
            assertFalse("${f.name} 不得直接使用 WebView", code.contains("WebView"))
        }
        listOf("MainActivity.kt", "PlayerActivity.kt", "OnlineFragment.kt", "FmFragment.kt").forEach { name ->
            val text = File("src/main/java/com/gusi/music/local/ui/$name").readText()
            assertFalse("$name 不得作为 WebView 壳", text.contains("webview", true))
        }
    }

    @Test
    fun fullscreenHidesTopSystemBarWithSafeInsets() {
        val theme = File("src/main/res/values/themes.xml").readText()
        assertTrue(theme.contains("android:statusBarColor\">@android:color/transparent"))
        val fs = File("src/main/java/com/gusi/music/local/ui/Fullscreen.kt").readText()
        assertTrue(fs.contains("WindowInsetsControllerCompat"))
        assertTrue(fs.contains("Type.statusBars()"))
        assertTrue(fs.contains("setDecorFitsSystemWindows(window, false)"))
    }

    @Test
    fun resourcesHaveNativeBottomNavigationPlayerAndOnline() {
        val mainXml = File("src/main/res/layout/activity_main.xml").readText()
        assertTrue(mainXml.contains("android:id=\"@+id/bottom_nav\""))
        assertTrue(mainXml.contains("android:id=\"@+id/nav_fm\""))
        assertTrue(mainXml.contains("android:id=\"@+id/nav_online\""))
        assertFalse(mainXml.contains("android:id=\"@+id/nav_playlists\""))
        assertTrue(File("src/main/res/layout/activity_player.xml").readText().contains("player_lyrics"))
        assertTrue(File("src/main/res/layout/fragment_online.xml").readText().contains("online_list"))
    }
}
