package com.gusi.music.local.ui

import android.content.Intent
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.databinding.ActivityQuickLoginBinding
import com.gusi.music.local.playback.PlaybackManager

/** 简单直白的首次登录 / 注册页：仅用户名、密码与两个明确动作，偏好与标签管理在 AccountActivity。 */
class QuickLoginActivity : AppCompatActivity() {

    private lateinit var b: ActivityQuickLoginBinding
    private var liquid: LiquidGradientDrawable? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        Skin.apply(this)
        super.onCreate(savedInstanceState)
        Fullscreen.apply(this)
        b = ActivityQuickLoginBinding.inflate(layoutInflater)
        setContentView(b.root)
        liquid = LiquidBackdrop.apply(this, b.root)
        Motion.sheetEnter(b.quickLoginRoot)
        refresh()

        b.quickLogin.setOnClickListener { Motion.springTap(b.quickLogin); submit(register = false) }
        b.quickRegister.setOnClickListener { Motion.springTap(b.quickRegister); submit(register = true) }
        b.quickSkip.setOnClickListener { Motion.springTap(b.quickSkip); finish() }
        b.quickAccountCenter.setOnClickListener {
            startActivity(Intent(this, AccountActivity::class.java))
            finish()
        }
    }

    override fun onResume() {
        super.onResume()
        liquid?.start()
        refresh()
    }

    override fun onPause() {
        liquid?.stop()
        super.onPause()
    }

    private fun refresh() {
        val acc = App.db.activeAccount()
        b.quickLoginStatus.text = if (acc == null) "当前：本地访客" else "当前已登录：${acc.displayName}（${acc.username}）"
    }

    private fun submit(register: Boolean) {
        val username = b.quickUsername.text.toString().trim()
        val password = b.quickPassword.text.toString()
        if (username.isEmpty()) {
            Ui.toast(this, "请输入用户名")
            return
        }
        if (password.length < 4) {
            Ui.toast(this, "密码至少 4 位")
            return
        }
        try {
            val acc = if (register) App.db.registerAccount(username, password)
            else App.db.loginAccount(username, password)
            b.quickPassword.text?.clear()
            App.db.setSetting("first_login_prompt_done", "1")
            PlaybackManager.refreshPersonalization()
            setResult(RESULT_OK, Intent())
            Ui.toast(this, if (register) "已注册并登录：${acc.displayName}" else "已登录：${acc.displayName}")
            // 第三十四轮：登录后风格多选（从未选过才弹），选完/跳过再进首页
            StylePicker.showIfNeeded(this, acc.username) { finish() }
        } catch (e: IllegalArgumentException) {
            Ui.toast(this, e.message ?: "账号操作失败")
        }
    }
}
