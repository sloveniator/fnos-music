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
        // 第三十四轮：点状态行重开音乐风格多选（预选已存；访客不弹）
        b.accountStatus.setOnClickListener {
            val acc = App.db.activeAccount()
            if (acc == null) {
                Ui.toast(this, "登录后才能选音乐风格")
            } else {
                StylePicker.show(this, acc.username, StylePicker.savedStyles(acc.username)) { refresh() }
            }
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
            // 第三十四轮：登录后风格多选（从未选过才弹）
            StylePicker.showIfNeeded(this, acc.username) { refresh() }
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
        val styles = if (account == null) emptyList() else StylePicker.savedStyles(account.username)
        b.accountStatus.text = if (account == null) "当前：本地访客"
        else "当前：${account.displayName}（${account.username}）· 音乐风格：" +
            (if (styles.isEmpty()) "未选择" else styles.joinToString(" · ")) + "（点此修改）"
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

/**
 * 第三十四轮入场音乐风格多选（与网页端同口径：20 种、白名单、跳过也算选过）。
 *
 * 存储：SharedPreferences 按账号用户名分键（chosen 标记 + 已选集合）。
 * 不调服务端 /web/api/prefs/styles 的原因：Android 端是本机账号体系，
 * 没有服务端会话 token（CloudApi 只有免登录 GET），调了只会 401；
 * 若以后 Android 接服务端账号登录，在 save() 里补 POST 即可。
 * 未登录绝不出现：只在登录/注册成功后（QuickLoginActivity / AccountActivity）
 * 与账号页手动重开时调用。
 */
internal object StylePicker {
    val OPTIONS = listOf(
        "流行", "摇滚", "民谣", "电子", "嘻哈", "爵士",
        "古典", "国风", "粤语", "欧美", "日韩", "轻音乐",
        "R&B", "金属", "乡村", "蓝调", "新世纪", "影视原声", "儿歌", "戏曲",
    )

    private fun chosenKey(username: String) = "style_prefs_chosen_$username"
    private fun stylesKey(username: String) = "style_prefs_$username"

    fun hasChosen(username: String): Boolean =
        App.prefs().getBoolean(chosenKey(username), false)

    fun savedStyles(username: String): List<String> =
        OPTIONS.filter { it in (App.prefs().getStringSet(stylesKey(username), emptySet()) ?: emptySet()) }

    private fun save(username: String, styles: List<String>) {
        App.prefs().edit()
            .putBoolean(chosenKey(username), true)
            .putStringSet(stylesKey(username), styles.toSet())
            .apply()
    }

    /** 登录/注册成功后调用：从未选过才弹，选完/跳过后回调 onDone；已选过直接回调。 */
    fun showIfNeeded(activity: AppCompatActivity, username: String, onDone: () -> Unit) {
        if (hasChosen(username)) {
            onDone()
            return
        }
        show(activity, username, savedStyles(username), onDone)
    }

    /** 全屏多选：中心唱片点+小标题、20 胶囊径向三圈扩散+风格动效、点选双色渐变+✓、
     *  底部「开始听歌」（选 ≥1 可点）+「先跳过」。保存后关层回调。 */
    fun show(activity: AppCompatActivity, username: String, initial: List<String>, onDone: () -> Unit) {
        val density = activity.resources.displayMetrics.density
        fun dp(v: Int) = (v * density).toInt()
        val chosen = initial.filter { it in OPTIONS }.toMutableSet()

        val root = android.widget.LinearLayout(activity).apply {
            orientation = android.widget.LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setBackgroundColor(Skin.resolve(activity, R.color.bg))
            setPadding(dp(20), dp(28), dp(20), dp(24))
        }

        val startBtn = TextView(activity).apply {
            text = "开始听歌"
            textSize = 16f
            setTypeface(null, android.graphics.Typeface.BOLD)
            gravity = Gravity.CENTER
            setPadding(dp(36), dp(14), dp(36), dp(14))
            isClickable = true
            isFocusable = true
        }
        fun paintStart() {
            val on = chosen.isNotEmpty()
            startBtn.isEnabled = on
            startBtn.alpha = if (on) 1f else 0.38f
            startBtn.setTextColor(Skin.resolve(activity, R.color.on_accent))
            startBtn.background = android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TL_BR,
                intArrayOf(
                    Skin.resolve(activity, R.color.accent),
                    Skin.resolve(activity, R.color.accent2),
                ),
            ).apply { cornerRadius = dp(999).toFloat() }
        }

        // 第三十七轮：以中心为原点一圈圈扩散（内圈3/中圈8/外圈9，角度错开、
        // 大小随圈层递减），入场逐圈扩散，每标签按自身风格漂浮动效。
        val orbit = android.widget.FrameLayout(activity).apply {
            layoutParams = android.widget.LinearLayout.LayoutParams(
                android.widget.LinearLayout.LayoutParams.MATCH_PARENT, dp(560),
            )
        }
        val centerBox = android.widget.LinearLayout(activity).apply {
            orientation = android.widget.LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            layoutParams = android.widget.FrameLayout.LayoutParams(
                dp(190), android.widget.FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER,
            )
        }
        centerBox.addView(TextView(activity).apply {
            text = "选你喜欢的风格"
            textSize = 17f
            setTypeface(null, android.graphics.Typeface.BOLD)
            setTextColor(Skin.resolve(activity, R.color.text_main))
            gravity = Gravity.CENTER
        })
        centerBox.addView(TextView(activity).apply {
            text = "可多选 · 推荐会按它来"
            textSize = 13f
            setTextColor(Skin.resolve(activity, R.color.muted))
            gravity = Gravity.CENTER
            setPadding(0, dp(8), 0, 0)
        })
        orbit.addView(centerBox)
        // [x%, y%] 径向三圈（与网页端移动坐标同口径）：内圈3/中圈8/外圈9
        val orbitPos = listOf(
            50 to 33, 59 to 66, 41 to 66,
            46 to 24, 67 to 27, 75 to 45, 75 to 62, 54 to 76, 33 to 74, 24 to 54, 30 to 35,
            39 to 11, 64 to 12, 83 to 31, 89 to 55, 73 to 82, 25 to 80, 49 to 90, 13 to 41, 17 to 26,
        )
        val ringOf = listOf(0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2)
        val sizes = listOf(14f to 14, 12.5f to 11, 11.5f to 10)
        OPTIONS.forEachIndexed { i, name ->
            val (fontSize, padH) = sizes[ringOf[i]]
            val chip = TextView(activity).apply {
                textSize = fontSize
                setTypeface(null, android.graphics.Typeface.BOLD)
                gravity = Gravity.CENTER
                setPadding(dp(padH), dp(11), dp(padH), dp(11))
                isClickable = true
                isFocusable = true
                layoutParams = android.widget.FrameLayout.LayoutParams(
                    android.widget.FrameLayout.LayoutParams.WRAP_CONTENT,
                    android.widget.FrameLayout.LayoutParams.WRAP_CONTENT,
                )
            }
            fun paintChip() {
                val on = name in chosen
                chip.text = if (on) "$name ✓" else name
                chip.setTextColor(
                    Skin.resolve(activity, if (on) R.color.on_accent else R.color.text_main),
                )
                chip.background = if (on) {
                    android.graphics.drawable.GradientDrawable(
                        android.graphics.drawable.GradientDrawable.Orientation.TL_BR,
                        intArrayOf(
                            Skin.resolve(activity, R.color.accent),
                            Skin.resolve(activity, R.color.accent2),
                        ),
                    ).apply { cornerRadius = dp(999).toFloat() }
                } else {
                    android.graphics.drawable.GradientDrawable().apply {
                        cornerRadius = dp(999).toFloat()
                        setColor(Skin.resolve(activity, R.color.accent_soft))
                        setStroke(dp(1), Skin.resolve(activity, R.color.line))
                    }
                }
            }
            paintChip()
            chip.setOnClickListener {
                if (name in chosen) chosen.remove(name) else chosen.add(name)
                paintChip()
                paintStart()
            }
            orbit.addView(chip)
            // 定位 + 入场扩散 + 风格漂浮（布局完成后按轨道尺寸算坐标）
            chip.post {
                val (px, py) = orbitPos[i]
                val tx = orbit.width * px / 100f - chip.width / 2f
                val ty = orbit.height * py / 100f - chip.height / 2f
                chip.x = orbit.width / 2f - chip.width / 2f
                chip.y = orbit.height * 0.50f - chip.height / 2f
                chip.alpha = 0f
                chip.animate().x(tx).y(ty).alpha(1f)
                    .setStartDelay(ringOf[i] * 200L + i * 35L).setDuration(650)
                    .setInterpolator(android.view.animation.OvershootInterpolator(1.2f))
                    .withEndAction {
                        // 每风格动效：摇滚快震/嘻哈弹跳/电子脉冲/其余慢漂摇曳
                        val (prop, amp, dur) = when (name) {
                            "摇滚", "金属" -> Triple("rotation", 2.4f, 420L)
                            "嘻哈", "儿歌" -> Triple("translationY", -dp(7).toFloat(), 560L)
                            "电子", "流行", "日韩", "影视原声" -> Triple("scaleX", 1.06f, 780L)
                            "爵士", "欧美", "R&B", "蓝调" -> Triple("translationX", dp(5).toFloat(), 1700L)
                            "民谣", "国风", "乡村", "戏曲" -> Triple("rotation", 2.2f, 2100L)
                            else -> Triple("translationY", -dp(5).toFloat(), 2400L)
                        }
                        val from = if (prop == "scaleX") 1f else 0f
                        android.animation.ObjectAnimator.ofFloat(chip, prop, from, amp).apply {
                            duration = dur
                            repeatMode = android.animation.ValueAnimator.REVERSE
                            repeatCount = android.animation.ValueAnimator.INFINITE
                            start()
                        }
                        if (prop == "scaleX") {
                            android.animation.ObjectAnimator.ofFloat(chip, "scaleY", 1f, amp).apply {
                                duration = dur
                                repeatMode = android.animation.ValueAnimator.REVERSE
                                repeatCount = android.animation.ValueAnimator.INFINITE
                                start()
                            }
                        }
                    }.start()
            }
        }
        root.addView(orbit)

        val dialog = android.app.Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
        val foot = android.widget.LinearLayout(activity).apply {
            orientation = android.widget.LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setPadding(0, dp(18), 0, 0)
        }
        foot.addView(TextView(activity).apply {
            text = "先跳过"
            textSize = 14.5f
            setTypeface(null, android.graphics.Typeface.BOLD)
            setTextColor(Skin.resolve(activity, R.color.muted))
            gravity = Gravity.CENTER
            setPadding(dp(18), dp(12), dp(18), dp(12))
            isClickable = true
            isFocusable = true
            setOnClickListener {
                save(username, emptyList())
                dialog.dismiss()
                onDone()
            }
        })
        paintStart()
        startBtn.setOnClickListener {
            if (chosen.isEmpty()) return@setOnClickListener
            save(username, OPTIONS.filter { it in chosen })
            dialog.dismiss()
            onDone()
        }
        foot.addView(startBtn)
        root.addView(foot)

        dialog.setContentView(
            android.widget.ScrollView(activity).apply {
                setBackgroundColor(Skin.resolve(activity, R.color.bg))
                addView(root)
            },
        )
        dialog.setCancelable(false)
        dialog.show()
    }
}
