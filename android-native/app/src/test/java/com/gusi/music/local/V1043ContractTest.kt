package com.gusi.music.local

import com.gusi.music.local.cloud.AppUpdaterLogic
import com.gusi.music.local.cloud.CloudApi
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.security.MessageDigest

/** v1.0.45：客户端直链下载与 APP 自动识别 / 自动下载 / 拉起安装契约。 */
class V1043ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)
    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)

    @Test
    fun versionIncrementedTo1043() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.45（code 44）",
            gradle.contains("versionCode = 49") && gradle.contains("versionName = \"1.0.48\""))
        assertTrue("关于弹窗同步 1.0.45",
            read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains(".setMessage(\"古四音乐 v1.0.48\")"))
        val script = root("android-native/tools/build-release-signed.bat")
        assertTrue("发布脚本同步 1.0.45 并生成分发清单",
            script.contains("gusi-music-local-1.0.48-release.apk") &&
                script.contains("gusi-music-latest.apk") &&
                script.contains("write-app-release.mjs"))
        assertTrue("README 同步 1.0.45", root("android-native/README.md").contains("v1.0.45"))
    }

    @Test
    fun androidInstallPermissionAndProviderDeclared() {
        val manifest = read("AndroidManifest.xml")
        assertTrue("声明安装未知应用权限",
            manifest.contains("android.permission.REQUEST_INSTALL_PACKAGES"))
        assertTrue("声明 FileProvider 供系统安装器读取 APK",
            manifest.contains("androidx.core.content.FileProvider") &&
                manifest.contains("android:authorities=\"\${applicationId}.fileprovider\"") &&
                manifest.contains("@xml/file_paths"))
        assertTrue("FileProvider 共享 cache/apk 路径",
            read("res/xml/file_paths.xml").contains("<cache-path name=\"apk\" path=\"apk/\" />"))
    }

    @Test
    fun autoUpdateWiredIntoStartupAndSettings() {
        val src = read("java/com/gusi/music/local/cloud/AppUpdater.kt")
        assertTrue("启动自动检查、流式下载、通知与安装器拉起齐备",
            src.contains("fun autoCheck(context: Context)") &&
                src.contains("FileProvider.getUriForFile") &&
                src.contains("Intent.ACTION_INSTALL_PACKAGE") &&
                src.contains("CloudApi.resolveUrl(release.apkUrl)") &&
                src.contains("NotificationCompat.Builder") &&
                !src.contains("PREF_LAST_CHECK"))
        assertTrue("App.kt 启动后台自动更新且不影响原有数据源更新",
            read("java/com/gusi/music/local/App.kt").contains("AppUpdater.autoCheck(this)") &&
                read("java/com/gusi/music/local/App.kt").contains("SourceUpdater.update(db)"))
        assertTrue("设置页提供检查更新入口",
            read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains("AppUpdater.checkAsync") &&
                read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains("AppUpdater.installReady"))
        assertEquals("https://music.slceleto.eu.org/api/app/download",
            CloudApi.BASE_URL + AppUpdaterLogic.parseRelease(VALID_JSON)!!.apkUrl)
    }

    @Test
    fun releaseParsingAndUrlWhitelist() {
        assertTrue(AppUpdaterLogic.isNewer(44, 43))
        assertFalse(AppUpdaterLogic.isNewer(43, 43))
        assertFalse(AppUpdaterLogic.isNewer(42, 43))
        val r = AppUpdaterLogic.parseRelease(VALID_JSON)!!
        assertEquals(44, r.versionCode)
        assertEquals("1.0.45", r.versionName)
        assertEquals("/api/app/download", r.apkUrl)
        assertEquals(1024L, r.size)
        assertEquals("b".repeat(64), r.sha256)
        assertNull(AppUpdaterLogic.parseRelease("{}"))
        assertNull(AppUpdaterLogic.parseRelease("""{"versionCode":0,"versionName":"1.0.45"}"""))
        assertNull(AppUpdaterLogic.parseRelease("""{"versionCode":44,"versionName":"1.0.45","apkUrl":"https://evil.example/a.apk"}"""))
        assertEquals("https://music.slceleto.eu.org/api/app/download", CloudApi.resolveUrl("/api/app/download"))
        assertNull(CloudApi.resolveUrl("https://evil.example/a.apk"))
        assertNull(CloudApi.resolveUrl("javascript:alert(1)"))
    }

    @Test
    fun apkIntegrityCheckUsesSizeAndSha256() {
        val tmp = File.createTempFile("gusi-apk-check", ".apk")
        try {
            tmp.writeBytes(byteArrayOf(1, 2, 3))
            val sha = MessageDigest.getInstance("SHA-256").digest(tmp.readBytes())
                .joinToString("") { "%02x".format(it) }
            assertTrue(AppUpdaterLogic.matches(tmp, 3L, sha))
            assertTrue(AppUpdaterLogic.matches(tmp, 0L, ""))
            assertFalse(AppUpdaterLogic.matches(tmp, 4L, sha))
            assertFalse(AppUpdaterLogic.matches(tmp, 3L, "0".repeat(64)))
        } finally {
            tmp.delete()
        }
    }

    @Test
    fun webAndServerDistributionWired() {
        val api = root("server/src/app-release/index.ts")
        assertTrue("服务端提供版本清单与 APK 流式下载",
            api.contains("/api/app/latest") && api.contains("/api/app/download") &&
                api.contains("application/vnd.android.package-archive") &&
                api.contains("SAFE_FILE"))
        val admin = root("server/src/admin/admin.ts")
        val appIdx = admin.indexOf("p.startsWith('/api/app/')")
        val authIdx = admin.indexOf("if (p.startsWith('/api/'))")
        assertTrue("客户端分发接口位于鉴权 /api/ 之前", appIdx > 0 && authIdx > appIdx)
        assertTrue("侧栏包含客户端直链下载按钮",
            root("ui/app/index.html").contains("href=\"/api/app/download\"") &&
                root("ui/app/index.html").contains("下载安卓客户端"))
        assertTrue("Dockerfile 内置 APK 与版本清单",
            root("Dockerfile").contains("GS_APP_RELEASE_DIR=/app/apk") &&
                root("Dockerfile").contains("COPY release/gusi-music-latest.apk ./apk/gusi-music-latest.apk") &&
                root("Dockerfile").contains("COPY release/latest.json ./apk/latest.json"))
        assertTrue(".dockerignore 放行签名 APK",
            root(".dockerignore").contains("!release/gusi-music-latest.apk"))
        assertNotNull(root("docker-compose.yml").let { if (it.contains("gusi-music:1.0.45")) it else null })
    }

    private companion object {
        const val VALID_JSON = """{"versionCode":44,"versionName":"1.0.45","apkUrl":"/api/app/download","size":1024,"sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","notes":"自动更新"}"""
    }
}
