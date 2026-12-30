package com.gusi.music.local.ui

import android.content.Intent
import android.os.Bundle
import android.view.Gravity
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.widget.TextViewCompat
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.databinding.ActivityAccountBinding
import com.gusi.music.local.playback.PlaybackManager

/** 本机账号与个性化中心：登录/注册/切换账号，查看按账号持久化的喜欢、不喜欢与标签权重。 */
class AccountActivity : AppCompatActivity() {

    private lateinit var b: ActivityAccountBinding
    private var liquid: LiquidGradientDrawable? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        Skin.apply(this)
        super.onCreate(savedInstanceState)
        Fullscreen.apply(this)
        b = ActivityAccountBinding.inflate(layoutInflater)
        setContentView(b.root)
        liquid = LiquidBackdrop.apply(this, b.root)
        Motion.sheetEnter(b.accountRoot)
        b.accountBack.setOnClickListener { finish() }
        b.accountLogin.setOnClickListener { Motion.springTap(b.accountLogin); submit(register = false) }
        b.accountRegister.setOnClickListener { Motion.springTap(b.accountRegister); submit(register = true) }
        b.accountLogout.setOnClickListener {
            Motion.springTap(b.accountLogout)
            App.db.logoutAccount()
            afterAccountChanged("已退出登录，当前为本地访客")
        }
        b.accountPersonalization.setOnCheckedChangeListener { _, checked ->
            App.db.setAccountPreference("personalization", if (checked) "1" else "0")
            PlaybackManager.refreshPersonalization()
            renderRuleSummary()
        }
        refresh()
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

    private fun submit(register: Boolean) {
        val username = b.accountUsername.text.toString().trim()
        val password = b.accountPassword.text.toString()
        if (username.isEmpty()) {
            Ui.toast(this, "请输入用户名")
            return
        }
        if (password.length < 4) {
            Ui.toast(this, "密码至少 4 位")
            return
        }
        try {
            val acc = if (register) App.db.registerAccount(username, password) else App.db.loginAccount(username, password)
            b.accountPassword.text?.clear()
            afterAccountChanged(if (register) "已注册并登录：${acc.displayName}" else "已登录：${acc.displayName}")
        } catch (e: IllegalArgumentException) {
            Ui.toast(this, e.message ?: "账号操作失败")
        }
    }

    private fun afterAccountChanged(msg: String) {
        PlaybackManager.refreshPersonalization()
        setResult(RESULT_OK, Intent())
        Ui.toast(this, msg)
        refresh()
    }

    private fun refresh() {
        val account = App.db.activeAccount()
        val aid = App.db.activeAccountId()
        val likes = App.db.likedIds(aid).size
        val dislikes = App.db.dislikedIds(aid).size
        val tags = App.db.tagWeights(aid).size
        b.accountStatus.text = if (account == null) "当前：本地访客" else "当前：${account.displayName}（${account.username}）"
        b.accountSummary.text = "喜欢 $likes 首 · 不喜欢 $dislikes 首 · 偏好标签 $tags 个（重启后仍保留）"
        b.accountPersonalization.isChecked = App.db.getAccountPreference("personalization", "1", aid) == "1"
        renderRuleSummary()

        b.accountList.removeAllViews()
        val accounts = App.db.accounts()
        b.accountListTitle.text = if (accounts.isEmpty()) "已保存账号（暂无，可先注册）" else "已保存账号（点击填入用户名）"
        accounts.forEach { acc ->
            val active = acc.id == aid
            b.accountList.addView(TextView(this).apply {
                text = if (active) "▶  ${acc.displayName}（${acc.username}）· 当前"
                else "${acc.displayName}（${acc.username}）· 点击登录"
                textSize = resources.getDimension(R.dimen.text_row) / resources.displayMetrics.scaledDensity
                TextViewCompat.setLineHeight(this, resources.getDimensionPixelSize(R.dimen.line_row))
                setTextColor(Skin.resolve(context, if (active) R.color.accent else R.color.text_main))
                gravity = Gravity.CENTER_VERTICAL
                val pad = (12 * resources.displayMetrics.density).toInt()
                setPadding(pad, pad / 2, pad, pad / 2)
                setOnClickListener {
                    b.accountUsername.setText(acc.username)
                    b.accountPassword.requestFocus()
                    Ui.toast(context, "请输入「${acc.username}」的密码后点登录")
                }
            })
        }

        val weights = App.db.tagWeights(aid).entries.sortedByDescending { kotlin.math.abs(it.value) }.take(8)
        b.accountTagWeights.text = if (weights.isEmpty()) {
            "偏好标签：暂无；点击喜欢或不喜欢歌曲后会自动累计标签权重"
        } else {
            "偏好标签权重：" + weights.joinToString(" · ") { (tag, w) ->
                val short = if (tag.length > 10) tag.take(10) + "…" else tag
                "$short ${if (w >= 0) "+" else ""}${"%.1f".format(w)}"
            }
        }
        val dbFile = applicationContext.getDatabasePath("gusi_local.db")
        b.accountStorageNote.text = "本地持久化：${dbFile.absolutePath}；偏好快照：${App.db.profileSnapshotFile(aid).name}"
    }

    private fun renderRuleSummary() {
        val aid = App.db.activeAccountId()
        val boost = App.db.getAccountPreference("favorite_boost", "6.0", aid).toDoubleOrNull() ?: 6.0
        val suppress = App.db.getAccountPreference("dislike_suppression", "0.02", aid).toDoubleOrNull() ?: 0.02
        val enabled = App.db.getAccountPreference("personalization", "1", aid) == "1"
        b.accountRuleSummary.text = if (enabled) {
            "喜欢权重 ×$boost · 不喜欢权重 ×$suppress（推送概率降至约 1/${(1.0 / suppress).toInt()}）· 标签亲和度联动"
        } else {
            "个性化已关闭：随机播放与推荐将退回等概率均匀抽样"
        }
    }
}
