package com.gusi.music.local.ui

import android.content.Intent
import android.content.res.ColorStateList
import android.os.Bundle
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.widget.SwitchCompat
import androidx.core.widget.TextViewCompat
import androidx.fragment.app.Fragment
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.cloud.AppUpdater
import com.gusi.music.local.databinding.FragmentSettingsBinding
import com.gusi.music.local.online.FmEngine
import com.gusi.music.local.online.OnlineRepository
import com.gusi.music.local.online.SourceUpdater
import kotlin.concurrent.thread

class SettingsFragment : Fragment(), Refreshable {

    companion object {
        private const val BADGE_DP = 24
        private const val ICON_DP = 14
    }

    /** 字号取自尺寸资源，随屏幕尺寸档位变化；getDimension 返回 px，折算回 sp 供 TextView.textSize 使用。 */
    private fun textSp(resId: Int): Float = resources.getDimension(resId) / resources.displayMetrics.scaledDensity
    private val TEXT_PAGE get() = textSp(R.dimen.text_page)
    private val TEXT_SECTION get() = textSp(R.dimen.text_section)
    private val TEXT_ROW get() = textSp(R.dimen.text_row)
    private val TEXT_SUB get() = textSp(R.dimen.text_sub)

    private var _b: FragmentSettingsBinding? = null
    private val b get() = _b!!

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        _b = FragmentSettingsBinding.inflate(inflater, container, false)
        buildUi()
        return b.root
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    override fun refresh() {
        if (_b == null) return
        buildUi()
    }

    private fun color(id: Int): Int = resources.getColor(id, requireContext().theme)

    /** dp 转 px：LayoutParams 与 margin 均以 px 为单位，必须按屏幕密度换算。 */
    private fun dp(value: Int): Int = (value * resources.displayMetrics.density + 0.5f).toInt()

    /** 独立 ImageView 以 fitCenter 完整渲染矢量图，避免 TextView 复合 drawable 度量导致的裁切。 */
    private fun iconView(iconRes: Int, tint: Int, sizeDp: Int): ImageView = ImageView(requireContext()).apply {
        layoutParams = LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp))
        scaleType = ImageView.ScaleType.FIT_CENTER
        setImageResource(iconRes)
        imageTintList = ColorStateList.valueOf(Skin.resolve(requireContext(), tint))
    }

    /** 统一 24dp 圆形图标徽标 + 14dp 完整图案（与 14sp 行标题字号等大）。 */
    private fun iconBadge(iconRes: Int, tint: Int, violet: Boolean = false, size: Int = BADGE_DP): LinearLayout =
        LinearLayout(requireContext()).apply {
            layoutParams = LinearLayout.LayoutParams(dp(size), dp(size)).apply { marginEnd = dp(12) }
            setBackgroundResource(if (violet) R.drawable.bg_setting_icon_violet else R.drawable.bg_setting_icon)
            gravity = Gravity.CENTER
            addView(iconView(iconRes, tint, ICON_DP))
        }

    /** 轻量箭头操作标识：仅可点击入口出现，纯信息行不显示。 */
    private fun chevronBadge(): ImageView = iconView(R.drawable.ic_chevron, R.color.muted, 12).apply {
        layoutParams = LinearLayout.LayoutParams(dp(20), dp(20)).apply { marginStart = dp(8) }
        setBackgroundResource(R.drawable.bg_setting_chevron)
    }

    /** 行间距只存在于相邻行之间，避免卡片末行叠加额外下边距。 */
    private fun rowParams(box: LinearLayout) = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
    ).apply { topMargin = if (box.childCount > 1) dp(8) else 0 } // 8dp = space.100

    private fun titleBlock(label: String, sub: String = ""): LinearLayout =
        LinearLayout(requireContext()).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            addView(TextView(context).apply {
                text = label
                textSize = TEXT_ROW
                TextViewCompat.setLineHeight(this, resources.getDimensionPixelSize(R.dimen.line_row))
                setTypeface(null, android.graphics.Typeface.BOLD)
                setTextColor(color(R.color.text_main))
            })
            if (sub.isNotEmpty()) addView(TextView(context).apply {
                text = sub
                textSize = TEXT_SUB
                TextViewCompat.setLineHeight(this, resources.getDimensionPixelSize(R.dimen.line_sub))
                setTextColor(color(R.color.muted))
                setPadding(0, resources.getDimensionPixelSize(R.dimen.space_025), 0, 0)
            })
        }

    private fun actionButton(label: String, iconRes: Int, onClick: () -> Unit): LinearLayout =
        LinearLayout(requireContext()).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundResource(R.drawable.bg_setting_action)
            setPadding(dp(16), dp(8), dp(16), dp(8))
            isClickable = true
            isFocusable = true
            setOnClickListener { onClick() }
            addView(iconView(iconRes, R.color.accent, 14).apply {
                layoutParams = LinearLayout.LayoutParams(dp(14), dp(14)).apply { marginEnd = dp(6) }
            })
            addView(TextView(context).apply {
                text = label
                textSize = TEXT_ROW
                setTypeface(null, android.graphics.Typeface.BOLD)
                setTextColor(Skin.resolve(requireContext(), R.color.accent))
            })
        }

    private fun section(iconRes: Int, title: String, violet: Boolean = false): LinearLayout =
        LinearLayout(requireContext()).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundResource(R.drawable.bg_card)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = resources.getDimensionPixelSize(R.dimen.space_200) }
            setPadding(dp(12), dp(12), dp(12), dp(12))
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(2), 0, 0, dp(8))
                addView(iconBadge(iconRes, R.color.accent, violet))
                addView(TextView(context).apply {
                    text = title
                    setTextColor(color(R.color.text_main))
                    textSize = TEXT_SECTION
                    TextViewCompat.setLineHeight(this, resources.getDimensionPixelSize(R.dimen.line_section))
                    typeface = android.graphics.Typeface.create("serif", android.graphics.Typeface.BOLD)
                })
            })
        }

    /** 可点击入口：图标徽标 + 标题/副标题 + 轻量箭头 + 按压态。 */
    private fun actionRow(
        box: LinearLayout,
        iconRes: Int,
        label: String,
        sub: String = "",
        tint: Int = R.color.text_main,
        violet: Boolean = false,
        onClick: () -> Unit,
    ): LinearLayout = LinearLayout(requireContext()).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        layoutParams = rowParams(box)
        setPadding(dp(8), dp(8), dp(8), dp(8))
        setBackgroundResource(R.drawable.bg_setting_tile)
        isClickable = true
        isFocusable = true
        setOnClickListener { onClick() }
        addView(iconBadge(iconRes, tint, violet))
        addView(titleBlock(label, sub))
        addView(chevronBadge())
        box.addView(this)
    }

    /** 开关入口：着色 Switch + 明确「开 / 关」状态文字。 */
    private fun switchRow(
        box: LinearLayout,
        iconRes: Int,
        label: String,
        sub: String,
        checked: Boolean,
        onChange: (Boolean) -> Unit,
    ) {
        val on = ColorStateList.valueOf(Skin.resolve(requireContext(), R.color.accent))
        val off = ColorStateList.valueOf(color(R.color.line))
        box.addView(LinearLayout(requireContext()).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = rowParams(box)
            setPadding(dp(8), dp(8), dp(8), dp(8))
            setBackgroundResource(R.drawable.bg_setting_row)
            addView(iconBadge(iconRes, R.color.text_main))
            addView(titleBlock(label, sub))
            addView(TextView(context).apply {
                text = if (checked) "开" else "关"
                textSize = TEXT_SUB
                setTextColor(Skin.resolve(requireContext(), if (checked) R.color.accent else R.color.muted))
                setPadding(0, 0, dp(8), 0)
            })
            addView(SwitchCompat(context).apply {
                isChecked = checked
                thumbTintList = on
                trackTintList = if (checked) on else off
                setOnCheckedChangeListener { _, c ->
                    trackTintList = if (c) on else off
                    onChange(c)
                }
            })
        })
    }

    /** 纯信息块：弱化底色、无箭头、无点击态，与可点击入口一眼可辨。 */
    private fun infoRow(box: LinearLayout, iconRes: Int, label: String, value: String) {
        box.addView(LinearLayout(requireContext()).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = rowParams(box)
            setPadding(dp(8), dp(8), dp(8), dp(8))
            setBackgroundResource(R.drawable.bg_setting_static)
            addView(iconBadge(iconRes, R.color.muted))
            addView(TextView(context).apply {
                text = label
                textSize = TEXT_ROW
                setTextColor(color(R.color.muted))
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { marginEnd = dp(8) }
            })
            addView(TextView(context).apply {
                text = value
                textSize = TEXT_ROW
                setTypeface(null, android.graphics.Typeface.BOLD)
                setTextColor(color(R.color.text_main))
                gravity = Gravity.END
                maxLines = 2
                ellipsize = android.text.TextUtils.TruncateAt.END
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            })
        })
    }

    /** 账号概览卡片：身份行 + 三列等宽统计 + 登录管理入口，替代文字堆叠的信息行。 */
    private fun accountOverviewCard(
        displayName: String,
        signedIn: Boolean,
        liked: Int,
        disliked: Int,
        tags: Int,
        onOpen: () -> Unit,
    ): LinearLayout {
        val card = LinearLayout(requireContext()).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundResource(R.drawable.bg_card)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = resources.getDimensionPixelSize(R.dimen.space_200) }
            setPadding(dp(12), dp(12), dp(12), dp(12))
        }
        card.addView(LinearLayout(requireContext()).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(2), 0, 0, dp(8))
            addView(iconBadge(R.drawable.ic_set_account, R.color.accent, violet = true))
            addView(TextView(context).apply {
                text = "账号与个性化"
                setTextColor(color(R.color.text_main))
                textSize = TEXT_SECTION
                TextViewCompat.setLineHeight(this, resources.getDimensionPixelSize(R.dimen.line_section))
                typeface = android.graphics.Typeface.create("serif", android.graphics.Typeface.BOLD)
            })
        })
        card.addView(LinearLayout(requireContext()).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = rowParams(card)
            setPadding(dp(8), dp(8), dp(8), dp(8))
            setBackgroundResource(R.drawable.bg_setting_static)
            addView(iconBadge(R.drawable.ic_set_account, if (signedIn) R.color.accent else R.color.muted, violet = signedIn))
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                addView(TextView(context).apply {
                    text = displayName
                    textSize = TEXT_ROW
                    setTypeface(null, android.graphics.Typeface.BOLD)
                    setTextColor(color(R.color.text_main))
                    maxLines = 1
                    ellipsize = android.text.TextUtils.TruncateAt.END
                })
                addView(TextView(context).apply {
                    text = if (signedIn) "按账号独立保存偏好" else "偏好仅保存在本机"
                    textSize = TEXT_SUB
                    TextViewCompat.setLineHeight(this, resources.getDimensionPixelSize(R.dimen.line_sub))
                    setTextColor(color(R.color.muted))
                    setPadding(0, dp(4), 0, 0)
                })
            })
            addView(TextView(context).apply {
                text = if (signedIn) "已登录" else "本地访客"
                textSize = TEXT_SUB
                setTypeface(null, android.graphics.Typeface.BOLD)
                setTextColor(Skin.resolve(context, if (signedIn) R.color.accent else R.color.muted))
                setBackgroundResource(R.drawable.bg_chip)
                setPadding(dp(10), dp(4), dp(10), dp(4))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { marginStart = dp(8) }
            })
        })
        card.addView(LinearLayout(requireContext()).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            layoutParams = rowParams(card)
            setPadding(dp(4), dp(16), dp(4), dp(16))
            setBackgroundResource(R.drawable.bg_setting_row)
            val stats = listOf("喜欢" to liked, "不喜欢" to disliked, "偏好标签" to tags)
            stats.forEachIndexed { index, (label, value) ->
                addView(LinearLayout(context).apply {
                    orientation = LinearLayout.VERTICAL
                    gravity = Gravity.CENTER
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    addView(TextView(context).apply {
                        text = value.toString()
                        textSize = TEXT_PAGE
                        typeface = android.graphics.Typeface.create(
                            android.graphics.Typeface.MONOSPACE, android.graphics.Typeface.BOLD)
                        setTextColor(if (index == 0) Skin.resolve(context, R.color.accent) else color(R.color.text_main))
                    })
                    addView(TextView(context).apply {
                        text = label
                        textSize = TEXT_SUB
                        setTextColor(color(R.color.muted))
                        setPadding(0, dp(4), 0, 0)
                    })
                })
                if (index < stats.size - 1) {
                    addView(android.view.View(context).apply {
                        layoutParams = LinearLayout.LayoutParams(dp(1), dp(28)).apply {
                            marginStart = dp(4)
                            marginEnd = dp(4)
                        }
                        setBackgroundColor(color(R.color.line))
                    })
                }
            }
        })
        actionRow(card, R.drawable.ic_set_account, "账号登录与偏好管理",
            "管理账号、标签与个性化推送", violet = true, onClick = onOpen)
        return card
    }

    /**
     * 皮肤色卡单选 v1.0.45：6 款三色液态渐变色卡（3 列 × 2 行），选中环 + 加粗名称；
     * 浅/深色由系统决定，这里只切换强调色系并即时重建当前界面。
     */
    private fun skinRow(box: LinearLayout) {
        val current = Skin.current()
        val grid = LinearLayout(requireContext()).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = rowParams(box)
            setPadding(
                resources.getDimensionPixelSize(R.dimen.space_100),
                resources.getDimensionPixelSize(R.dimen.space_100),
                resources.getDimensionPixelSize(R.dimen.space_100),
                resources.getDimensionPixelSize(R.dimen.space_100)
            )
            setBackgroundResource(R.drawable.bg_setting_row)
        }
        Skin.OPTIONS.chunked(3).forEach { chunk ->
            val row = LinearLayout(requireContext()).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            chunk.forEach { opt ->
                val selected = opt.id == current
                row.addView(LinearLayout(requireContext()).apply {
                    orientation = LinearLayout.VERTICAL
                    gravity = Gravity.CENTER
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    setPadding(dp(2), dp(6), dp(2), dp(6))
                    addView(android.view.View(context).apply {
                        val size = resources.getDimensionPixelSize(R.dimen.skin_swatch)
                        layoutParams = LinearLayout.LayoutParams(size * 3 / 2, size)
                        background = android.graphics.drawable.GradientDrawable(
                            android.graphics.drawable.GradientDrawable.Orientation.TL_BR,
                            intArrayOf(opt.swatch, opt.swatch2, opt.swatch3)
                        ).apply {
                            cornerRadius = resources.getDimension(R.dimen.radius_s)
                            setStroke(
                                if (selected) dp(2) else dp(1),
                                Skin.resolve(requireContext(), if (selected) R.color.accent else R.color.line)
                            )
                        }
                    })
                    addView(TextView(context).apply {
                        text = opt.name
                        textSize = TEXT_SUB
                        setTextColor(Skin.resolve(requireContext(), if (selected) R.color.accent else R.color.muted))
                        setTypeface(null, if (selected) android.graphics.Typeface.BOLD else android.graphics.Typeface.NORMAL)
                        setPadding(0, dp(4), 0, 0)
                    })
                    isClickable = true
                    isFocusable = true
                    contentDescription = "皮肤 ${opt.name}"
                    Motion.pressable(this)
                    setOnClickListener {
                        if (Skin.current() == opt.id) return@setOnClickListener
                        Skin.select(opt.id)
                        Ui.toast(requireContext(), "已切换皮肤：${opt.name}")
                        requireActivity().recreate()
                    }
                })
            }
            grid.addView(row)
        }
        box.addView(grid)
    }

    private fun buildUi() {
        b.settingsRoot.removeAllViews()
        val stats = App.db.stats()

        b.settingsRoot.addView(LinearLayout(requireContext()).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(2), 0, 0, dp(16))
            addView(TextView(context).apply {
                text = "设置"
                setTextColor(color(R.color.text_main))
                textSize = TEXT_PAGE
                TextViewCompat.setLineHeight(this, resources.getDimensionPixelSize(R.dimen.line_page))
                typeface = android.graphics.Typeface.create("serif", android.graphics.Typeface.BOLD)
            })
            addView(TextView(context).apply {
                text = "外观 · 曲库治理 · 在线数据源 · 播放偏好"
                textSize = TEXT_SUB
                TextViewCompat.setLineHeight(this, resources.getDimensionPixelSize(R.dimen.line_sub))
                setTextColor(color(R.color.muted))
                setPadding(0, dp(4), 0, 0)
            })
        })
        val aid = App.db.activeAccountId()
        val active = App.db.activeAccount()
        b.settingsRoot.addView(accountOverviewCard(
            displayName = active?.displayName ?: "本地访客",
            signedIn = active != null,
            liked = App.db.likedIds(aid).size,
            disliked = App.db.dislikedIds(aid).size,
            tags = App.db.tagWeights(aid).size,
        ) {
            startActivity(Intent(requireContext(), AccountActivity::class.java))
        })

        val look = section(R.drawable.ic_set_palette, "外观与皮肤")
        actionRow(look, R.drawable.ic_set_info, "主题模式", "浅色 / 深色 / 自动（当前：" + when (App.prefs().getString("theme_mode", "auto")) { "light" -> "浅色"; "dark" -> "深色"; else -> "自动" } + "）") {
            val opts = arrayOf("浅色", "深色", "自动")
            androidx.appcompat.app.AlertDialog.Builder(requireContext())
                .setTitle("主题模式")
                .setItems(opts) { _, which ->
                    val mode = arrayOf("light", "dark", "auto")[which]
                    App.prefs().edit().putString("theme_mode", mode).apply()
                    androidx.appcompat.app.AppCompatDelegate.setDefaultNightMode(
                        when (mode) {
                            "light" -> androidx.appcompat.app.AppCompatDelegate.MODE_NIGHT_NO
                            "dark" -> androidx.appcompat.app.AppCompatDelegate.MODE_NIGHT_YES
                            else -> androidx.appcompat.app.AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
                        }
                    )
                    refresh()
                }.show()
        }
        switchRow(look, R.drawable.ic_set_palette, "旋转封面", "播放时唱片封面旋转（20 秒/圈）", App.db.getSetting("rotating_cover", "1") == "1") { checked ->
            App.db.setSetting("rotating_cover", if (checked) "1" else "0")
        }
        switchRow(look, R.drawable.ic_set_info, "首页趋势", "首页显示在线精选/趋势区块", App.db.getSetting("trending_enabled", "1") == "1") { checked ->
            App.db.setSetting("trending_enabled", if (checked) "1" else "0")
        }
        skinRow(look)
        b.settingsRoot.addView(look)
        buildOnlineSection()

        // 本地音乐只在一个层级表达：浏览 / 导入 / 扫描 / 统计，删除与底栏和首页重复的导航快捷入口
        val lib = section(R.drawable.ic_set_folder, "本地音乐管理")
        actionRow(lib, R.drawable.ic_set_songs, "浏览本地歌曲", "按歌曲 / 专辑 / 歌手 / 文件夹查看与搜索") {
            (activity as? MainActivity)?.showTab("songs")
        }
        actionRow(lib, R.drawable.ic_set_folder, "导入指定文件夹（含 .lrc 歌词）", "打开系统文件夹选择器，只扫描所选文件夹，不扫描全机") {
            (activity as? MainActivity)?.openImport()
        }
        actionRow(lib, R.drawable.ic_set_scan, "扫描设备曲库", "读取 MediaStore 音频标签与内嵌封面") {
            (activity as? MainActivity)?.rescan()
        }
        infoRow(lib, R.drawable.ic_set_stats, "曲库统计", "${stats.trackCount} 首本地曲目 · ${stats.playlistCount} 个歌单 · ${Ui.size(stats.totalBytes)}")
        // v1.0.58 第十三轮：导入整合到设置（歌单页回归纯净，只管自己的歌单）；
        // 平台链接/Spotify/清单文件导入在网页设置页「导入」一处，App 歌单页本就只有自己的歌单
        actionRow(lib, R.drawable.ic_set_folder, "导入歌单（平台链接 / Spotify / 清单文件）", "在网页设置页「导入」统一操作，导入结果建为我的歌单或加入下载队列") {
            AlertDialog.Builder(requireContext())
                .setTitle("导入歌单")
                .setMessage("外部歌单导入已整合到网页端「设置 → 导入」一处：平台分享链接（汽水/网易云/酷我/咪咕）、Spotify 公开歌单、CSV/M3U/TXT 清单文件打分确认。歌单页只保留自己的歌单管理。")
                .setPositiveButton("知道了", null)
                .show()
        }
        // v1.0.57 曲库治理入口同步：查重/升级/模板/续传在 NAS 服务端，网页设置页操作；
        // v1.0.58 下载设置网页端已 chips 紧凑化（目录/文件名/冲突/并行打勾两三行）
        actionRow(lib, R.drawable.ic_set_clean, "曲库治理与下载设置", "网页设置页操作：查重清理只进回收站；下载设置打勾 chips 两三行搞定") {
            AlertDialog.Builder(requireContext())
                .setTitle("曲库治理")
                .setMessage("NAS 曲库的查重报告、重复清理（只进回收站，可恢复）、低音质一键升级，以及下载目录/文件名模板、冲突策略、并行数与断点续传，都在网页端「设置 → 曲库治理 / 下载设置」操作，服务端真生效。")
                .setPositiveButton("知道了", null)
                .show()
        }
        b.settingsRoot.addView(lib)

        val fm = section(R.drawable.ic_set_fm, "在线 FM", violet = true)
        switchRow(fm, R.drawable.ic_set_fm, "打开 APP 自动续播上次 FM 频道", "重启应用后自动恢复上次收听的电台", App.db.getSetting("fm_autoplay", "0") == "1") { checked ->
            App.db.setSetting("fm_autoplay", if (checked) "1" else "0")
        }
        actionRow(fm, R.drawable.ic_set_source, "FM 音源选择", "在「在线 FM」页可切换自动（汽水优先）/ 汽水音乐 / 酷我音乐", violet = true) {
            (activity as? MainActivity)?.showTab("fm")
        }
        b.settingsRoot.addView(fm)

        buildWebDavSection()

        val pref = section(R.drawable.ic_set_play, "播放与交互")
        // v1.0.49 音效从播放界面移入设置：入口打开既有 EQ 界面，实时生效不变
        actionRow(pref, R.drawable.ic_player_eq, "音效", "均衡器与音效预设，实时生效") {
            startActivity(Intent(requireContext(), AudioFxActivity::class.java))
        }
        switchRow(pref, R.drawable.ic_set_play, "记住每首歌的播放进度", "再次播放同一曲目时从上次位置继续", App.db.getSetting("remember_pos", "1") == "1") { checked ->
            App.db.setSetting("remember_pos", if (checked) "1" else "0")
        }
        switchRow(pref, R.drawable.ic_set_info, "退出前需连续两次返回", "首页等一级页面需 2 秒内连按两次返回键或右滑才退出", App.db.getSetting("double_back_exit", "1") == "1") { checked ->
            App.db.setSetting("double_back_exit", if (checked) "1" else "0")
        }
        b.settingsRoot.addView(pref)

        val maint = section(R.drawable.ic_set_clean, "整理与清理", violet = true)
        actionRow(maint, R.drawable.ic_set_clean, "清空回收站（${stats.trashCount} 首）", "仅移除曲库记录，不动设备音频文件", tint = R.color.danger) {
            if (stats.trashCount == 0) {
                Ui.toast(requireContext(), "回收站是空的")
            } else {
                AlertDialog.Builder(requireContext())
                    .setTitle("清空回收站？")
                    .setMessage("将移除 ${stats.trashCount} 条曲库记录，设备上的原始音频文件不会被删除。")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("清空") { _, _ -> App.db.emptyTrash(); refresh() }
                    .show()
            }
        }
        actionRow(maint, R.drawable.ic_set_folder, "清除文件夹导入记录", "只移除导入曲库记录，不删除设备原文件", tint = R.color.danger) {
            AlertDialog.Builder(requireContext())
                .setTitle("清除文件夹导入记录？")
                .setMessage("删除后可通过「导入指定文件夹」重新导入。")
                .setNegativeButton("取消", null)
                .setPositiveButton("清除") { _, _ ->
                    App.db.clearImported()
                    refresh()
                }.show()
        }
        b.settingsRoot.addView(maint)

        // 关于独立成卡：显示当前版本，并提供手动检查/安装更新
        val about = LinearLayout(requireContext()).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundResource(R.drawable.bg_card)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = 16 }
            setPadding(dp(12), dp(12), dp(12), dp(12))
        }
        actionRow(about, R.drawable.ic_set_info, "关于") {
            AlertDialog.Builder(requireContext())
                .setTitle("关于")
                .setMessage("古四音乐 v1.0.58")
                .setPositiveButton("确定", null)
                .show()
        }
        actionRow(about, R.drawable.ic_set_info, "分享应用", "把古四音乐分享给朋友") {
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, "古四音乐 · NAS 私人音乐库")
            }
            startActivity(Intent.createChooser(send, "分享应用"))
        }
        actionRow(about, R.drawable.ic_set_info, "检查更新", "自动识别云端新版本并下载安装包") {
            if (!AppUpdater.installReady(requireContext())) {
                AppUpdater.checkAsync(requireContext()) { msg -> Ui.toast(requireContext(), msg) }
            }
        }
        b.settingsRoot.addView(about)
    }

    /** 在线数据源 featured 卡片：状态一目了然，两个操作按钮均有图标与明确文案。 */
    private fun buildOnlineSection() {
        SourceUpdater.seedBuiltins(App.db)
        val builtinCount = OnlineRepository.enabledBuiltins(App.db).size
        val jsSources = OnlineRepository.enabledJsSources(App.db)
        val last = App.db.getSetting("source_last_result", "尚未更新")
        val lastAt = App.db.getSetting("source_last_update", "")
        val time = lastAt.toLongOrNull()?.let {
            java.text.SimpleDateFormat("MM-dd HH:mm", java.util.Locale.CHINA).format(it)
        } ?: "未执行"

        val box = section(R.drawable.ic_set_source, "在线数据源", violet = true)
        box.addView(LinearLayout(requireContext()).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(4), 0, dp(4), 0)
            addView(TextView(context).apply {
                text = "内置 $builtinCount 源 · 第三方 ${jsSources.size} 源 · 上次 $time"
                textSize = TEXT_SUB
                setTextColor(color(R.color.muted))
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            })
        })
        box.addView(LinearLayout(requireContext()).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(4), 0, dp(4), 0)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(8) }
            addView(actionButton("管理数据源", R.drawable.ic_set_source) {
                startActivity(Intent(requireContext(), SourceManagerActivity::class.java))
            })
            addView(actionButton("一键更新", R.drawable.ic_set_update) {
                Ui.toast(requireContext(), "正在更新数据源…")
                thread {
                    val r = runCatching { SourceUpdater.update(App.db) }.getOrNull()
                    FmEngine.clearCaches()
                    requireActivity().runOnUiThread {
                        Ui.toast(requireContext(), r?.message ?: "更新失败，请检查网络")
                        refresh()
                    }
                }
            }.apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { marginStart = dp(8) }
            })
        })
        box.addView(TextView(requireContext()).apply {
            text = last
            textSize = TEXT_SUB
            setTextColor(color(R.color.muted))
            setPadding(dp(4), 0, dp(4), 0)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(8) }
            maxLines = 2
        })
        b.settingsRoot.addView(box)
    }

    private fun buildWebDavSection() {
        val box = section(R.drawable.ic_set_webdav, "WebDAV 远程文件夹", violet = true)
        actionRow(box, R.drawable.ic_set_webdav, "添加 WebDAV 账号", "支持 NAS / AList / 网盘 WebDAV，远程刮削索引与播放", violet = true) {
            webdavDialog(null) { a ->
                App.db.saveWebDavAccount(a)
                refresh()
            }
        }
        App.db.webDavAccounts().forEach { a ->
            val idx = App.db.webDavIndex(a.id).count { !it.isDir && com.gusi.music.local.webdav.WebDavClient.isAudio(it.name) }
            val rv = actionRow(box, R.drawable.ic_set_webdav, a.name,
                "${a.url} · 已索引 $idx 首 · 点击打开 · 长按删除", violet = true) {
                startActivity(Intent(requireContext(), WebDavActivity::class.java).putExtra("account_id", a.id))
            }
            rv.setOnLongClickListener {
                AlertDialog.Builder(requireContext()).setTitle("删除账号「${a.name}」？")
                    .setMessage("只删除本机索引与账号配置，不删除远程文件。")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("删除") { _, _ -> App.db.deleteWebDavAccount(a.id); refresh() }.show()
                true
            }
        }
        b.settingsRoot.addView(box)
    }

    private fun webdavDialog(existing: com.gusi.music.local.db.Database.WebDavAccount?, onSave: (com.gusi.music.local.db.Database.WebDavAccount) -> Unit) {
        val ctx = requireContext()
        val container = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(32), dp(16), dp(32), dp(8))
        }
        fun field(hint: String, value: String, inputType: Int = android.text.InputType.TYPE_CLASS_TEXT): android.widget.EditText =
            android.widget.EditText(ctx).apply {
                this.hint = hint; setText(value); this.inputType = inputType
                setTextColor(color(R.color.text_main))
                setHintTextColor(color(R.color.muted))
                container.addView(this)
            }
        val name = field("显示名称（如 群晖音乐）", existing?.name.orEmpty())
        val url = field("WebDAV 地址（https://host:port/dav）", existing?.url.orEmpty(), android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_URI)
        val user = field("用户名（匿名可留空）", existing?.username.orEmpty())
        val pass = field("密码", existing?.password.orEmpty(), android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD)
        AlertDialog.Builder(ctx).setTitle(if (existing == null) "添加 WebDAV 账号" else "编辑 WebDAV 账号")
            .setView(container)
            .setNegativeButton("取消", null)
            .setPositiveButton("保存") { _, _ ->
                if (url.text.toString().trim().isEmpty()) {
                    Ui.toast(ctx, "请填写 WebDAV 地址")
                    return@setPositiveButton
                }
                onSave(com.gusi.music.local.db.Database.WebDavAccount(
                    id = existing?.id ?: 0,
                    name = name.text.toString().trim().ifBlank { "WebDAV" },
                    url = url.text.toString().trim(),
                    username = user.text.toString().trim(),
                    password = pass.text.toString(),
                ))
            }.show()
    }

}
