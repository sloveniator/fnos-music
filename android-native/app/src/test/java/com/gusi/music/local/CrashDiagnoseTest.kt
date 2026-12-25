package com.gusi.music.local

import android.os.Bundle
import android.view.View
import android.view.ViewTreeObserver
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.gusi.music.local.ui.MainActivity
import com.gusi.music.local.ui.PlayerActivity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 诊断：v1.0.4 全屏壳层 / 配置重建 / 横屏双栏在真实 insets 与配置变更序列下是否可复现崩溃。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CrashDiagnoseTest {

    private fun dispatchGlobalLayout(v: View) {
        val method = ViewTreeObserver::class.java.getDeclaredMethod("dispatchOnGlobalLayout")
        method.isAccessible = true
        method.invoke(v.viewTreeObserver)
    }

    @Test
    fun mainActivitySurvivesInsetsDispatchAndRepeatedGlobalLayout() {
        val activity = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        val root = activity.window.decorView.findViewById<View>(android.R.id.content)!!
        val insets = WindowInsetsCompat.Builder()
            .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.of(0, 36, 0, 48))
            .setInsets(WindowInsetsCompat.Type.displayCutout(), Insets.of(0, 36, 0, 0))
            .build()
        ViewCompat.dispatchApplyWindowInsets(root, insets)
        repeat(20) {
            dispatchGlobalLayout(root)
            ViewCompat.dispatchApplyWindowInsets(root, insets)
        }
        assertEquals(0, root.paddingBottom)
        assertNotNull(activity.findViewById<View>(R.id.bottom_nav))
    }

    @Test
    fun mainActivitySurvivesConfigurationRecreationWithSavedTab() {
        val c1 = Robolectric.buildActivity(MainActivity::class.java).setup()
        c1.get().showTab("online")
        val state = Bundle()
        c1.saveInstanceState(state)
        c1.destroy()

        val c2 = Robolectric.buildActivity(MainActivity::class.java).create(state).start().resume()
        c2.get().showTab("fm")
        val state2 = Bundle()
        c2.saveInstanceState(state2)
        c2.destroy()

        val third = Robolectric.buildActivity(MainActivity::class.java).create(state2).start().resume().get()
        assertEquals("fm", state2.getString("tab"))
        assertNotNull(third.findViewById<View>(R.id.bottom_nav))
    }

    @Test
    fun fmAutoplayRecreationDoesNotCrash() {
        App.db.setSetting("fm_autoplay", "1")
        val c1 = Robolectric.buildActivity(MainActivity::class.java).setup()
        val state = Bundle()
        c1.saveInstanceState(state)
        c1.destroy()
        Robolectric.buildActivity(MainActivity::class.java).create(state).start().resume().get()
    }

    @Test
    fun fmAutoplayRecreatesWhileOnFmTab() {
        App.db.setSetting("fm_autoplay", "1")
        val c1 = Robolectric.buildActivity(MainActivity::class.java).setup()
        c1.get().showTab("fm")
        val state = Bundle()
        c1.saveInstanceState(state)
        c1.destroy()

        val c2 = Robolectric.buildActivity(MainActivity::class.java).create(state).start().resume().get()
        val fmFragments = c2.supportFragmentManager.fragments.count { it.tag == "fm" }
        assertEquals("重建后 fm Fragment 不得重复添加", 1, fmFragments)
    }

    @Test
    fun fullscreenApplyIsIdempotentAcrossRepeatedInsets() {
        val activity = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        val root = activity.window.decorView.findViewById<View>(android.R.id.content)!!
        val nav = activity.findViewById<View>(R.id.bottom_nav)!!
        val baseBottom = nav.paddingBottom
        val insets = WindowInsetsCompat.Builder()
            .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.of(0, 36, 0, 48))
            .setInsets(WindowInsetsCompat.Type.displayCutout(), Insets.of(90, 36, 0, 0))
            .build()

        com.gusi.music.local.ui.Fullscreen.apply(activity, nav)
        repeat(15) {
            ViewCompat.dispatchApplyWindowInsets(root, insets)
            dispatchGlobalLayout(root)
        }
        assertEquals(baseBottom + 48, nav.paddingBottom)
        assertEquals(90, root.paddingLeft)

        // 重复 apply 不得叠加 padding 或重复注册监听
        com.gusi.music.local.ui.Fullscreen.apply(activity, nav)
        repeat(15) {
            ViewCompat.dispatchApplyWindowInsets(root, insets)
            dispatchGlobalLayout(root)
        }
        assertEquals(baseBottom + 48, nav.paddingBottom)
        assertEquals(90, root.paddingLeft)
    }

    @Test
    fun crashRecorderPersistsAndClearsStackTrace() {
        val ctx = org.robolectric.RuntimeEnvironment.getApplication()
        CrashRecorder.clear(ctx)
        org.junit.Assert.assertNull(CrashRecorder.read(ctx))
        java.io.File(ctx.filesDir, "crash_last.log").writeText("FATAL EXCEPTION\njava.lang.RuntimeException: boom", Charsets.UTF_8)
        org.junit.Assert.assertTrue(CrashRecorder.read(ctx)!!.contains("RuntimeException: boom"))
        CrashRecorder.clear(ctx)
        org.junit.Assert.assertNull(CrashRecorder.read(ctx))
    }

    @Test
    fun jsSourceRuntimeUsesConcurrentContainersAndGenerationGuard() {
        val cls = com.gusi.music.local.online.JsSourceRuntime::class.java
        val pending = cls.getDeclaredField("pending")
        val invokeFutures = cls.getDeclaredField("invokeFutures")
        pending.isAccessible = true
        invokeFutures.isAccessible = true
        org.junit.Assert.assertTrue("pending 必须并发安全",
            java.util.concurrent.ConcurrentHashMap::class.java.isAssignableFrom(pending.type))
        org.junit.Assert.assertTrue("invokeFutures 必须并发安全",
            java.util.concurrent.ConcurrentHashMap::class.java.isAssignableFrom(invokeFutures.type))
        assertNotNull(cls.getDeclaredField("generation"))
    }

    @Test
    @Config(sdk = [34])
    fun v27ThemeKeepsDefaultItems() {
        val activity = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        val a = activity.theme.obtainStyledAttributes(intArrayOf(
            androidx.appcompat.R.attr.colorPrimary, android.R.attr.windowBackground, android.R.attr.statusBarColor))
        val colorPrimary = a.getColor(0, 0)
        val windowBackground = a.getColor(1, 0)
        val statusBarColor = a.getColor(2, 0)
        a.recycle()
        org.junit.Assert.assertNotEquals("v27 主题不得丢失 colorPrimary", 0, colorPrimary)
        org.junit.Assert.assertEquals("v27 主题不得丢失应用背景色",
            androidx.core.content.ContextCompat.getColor(activity, R.color.bg), windowBackground)
        org.junit.Assert.assertEquals("v27 主题不得丢失透明状态栏",
            android.graphics.Color.TRANSPARENT, statusBarColor)
    }

    @Test
    @Config(qualifiers = "land")
    fun playerActivitySurvivesInsetsDispatchInLandscape() {
        val activity = Robolectric.buildActivity(PlayerActivity::class.java).setup().get()
        val root = activity.window.decorView.findViewById<View>(android.R.id.content)!!
        val insets = WindowInsetsCompat.Builder()
            .setInsets(WindowInsetsCompat.Type.displayCutout(), Insets.of(88, 0, 0, 0))
            .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.of(0, 0, 0, 48))
            .build()
        ViewCompat.dispatchApplyWindowInsets(root, insets)
        repeat(10) { dispatchGlobalLayout(root) }
        assertNotNull(activity.findViewById<View>(R.id.player_play))
    }
}
