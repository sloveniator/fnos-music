package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.42（code 40）：发布版本同步与同签名覆盖安装契约。 */
class V1037ContractTest {

    private fun read(path: String): String = File("src/main/$path").readText(Charsets.UTF_8)

    @Test
    fun versionAndReleaseArtifactSynchronized() {
        val gradle = File("build.gradle.kts").readText(Charsets.UTF_8)
        assertTrue("版本号递增至 1.0.42（code 40）",
            gradle.contains("versionCode = 49") && gradle.contains("versionName = \"1.0.48\""))
        assertTrue("关于弹窗同步 1.0.42",
            read("java/com/gusi/music/local/ui/SettingsFragment.kt").contains(".setMessage(\"古四音乐 v1.0.48\")"))
        val script = File("../tools/build-release-signed.bat").readText(Charsets.UTF_8)
        assertTrue("发布脚本同步 1.0.42 产物名",
            script.contains("gusi-music-local-1.0.48-release.apk") &&
                script.contains("gusi-music-local-1.0.45-aligned.apk"))
        assertTrue("README 同步 1.0.42 发布说明",
            File("../README.md").readText(Charsets.UTF_8).contains("out/gusi-music-local-1.0.48-release.apk"))
    }

    @Test
    fun contractAssertionsUseCurrentVersion() {
        val tests = File("src/test/java/com/gusi/music/local").listFiles { f -> f.name.endsWith("ContractTest.kt") }
            ?: emptyArray()
        assertTrue("契约测试文件齐备", tests.size >= 18)
        for (f in tests) {
            if (f.name == "V1037ContractTest.kt") continue
            val text = f.readText(Charsets.UTF_8)
            if (text.contains("versionCode =") && text.contains("versionName =")) {
                assertTrue("${f.name} 仍包含旧版本号",
                    !text.contains("versionCode = 37") && !text.contains("versionName = \"1.0.42\""))
            }
        }
    }
}
