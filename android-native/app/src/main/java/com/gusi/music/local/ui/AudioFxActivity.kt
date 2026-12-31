package com.gusi.music.local.ui

import android.graphics.Typeface
import android.os.Bundle
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.gusi.music.local.R
import com.gusi.music.local.databinding.ActivityAudioFxBinding
import com.gusi.music.local.playback.AudioFx

/** 一键音效模式面板：12 段 EQ 曲线 + 打包好的固定模式卡片，点一下即生效，无需逐项 DIY。 */
class AudioFxActivity : AppCompatActivity() {

    private lateinit var b: ActivityAudioFxBinding
    private var cfg = AudioFx.load()
    private val modeCards = mutableListOf<Pair<String, LinearLayout>>()

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density + 0.5f).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        Skin.apply(this)
        super.onCreate(savedInstanceState)
        Fullscreen.apply(this)
        b = ActivityAudioFxBinding.inflate(layoutInflater)
        setContentView(b.root)
        Motion.pageEnter(b.root)

        AudioFx.MODES.forEach { m ->
            val card = modeCard(m)
            modeCards.add(m.id to card)
            b.fxModes.addView(card)
        }

        b.fxSwitch.setOnCheckedChangeListener { _, checked ->
            val nextMode = if (checked && cfg.modeId == AudioFx.MODE_NORMAL) "pop" else cfg.modeId
            applyNext(AudioFx.Config(enabled = checked, modeId = nextMode))
        }
        b.fxClose.setOnClickListener { finish() }
        b.fxDone.setOnClickListener { AudioFx.apply(cfg); finish() }
        b.fxReset.setOnClickListener { applyNext(AudioFx.Config()) }
        syncControls()
    }

    private fun modeCard(m: AudioFx.SoundMode): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(14), dp(16), dp(14))
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { bottomMargin = dp(8) }
        setOnClickListener {
            Motion.springTap(this)
            applyNext(AudioFx.Config(
                enabled = m.id != AudioFx.MODE_NORMAL,
                modeId = m.id,
            ))
        }
        addView(TextView(context).apply {
            text = m.name
            textSize = resources.getDimension(R.dimen.text_section) / resources.displayMetrics.scaledDensity
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(getColor(R.color.text_main))
        })
        addView(TextView(context).apply {
            text = m.subtitle
            textSize = resources.getDimension(R.dimen.text_caption) / resources.displayMetrics.scaledDensity
            setTextColor(getColor(R.color.muted))
            setPadding(0, dp(3), 0, 0)
        })
        val spec = if (m.id == AudioFx.MODE_NORMAL) {
            "12 段均衡 · 旁路与母带一致"
        } else {
            val reverb = when (m.reverb) {
                android.media.audiofx.PresetReverb.PRESET_NONE -> "无混响"
                android.media.audiofx.PresetReverb.PRESET_SMALLROOM -> "小房间"
                android.media.audiofx.PresetReverb.PRESET_MEDIUMROOM -> "中房间"
                android.media.audiofx.PresetReverb.PRESET_MEDIUMHALL -> "中厅"
                android.media.audiofx.PresetReverb.PRESET_LARGEHALL -> "大厅"
                else -> "空间混响"
            }
            "12 段 EQ · 声场 ${m.virtual / 10}% · $reverb" + if (m.limiter) " · 限幅" else ""
        }
        addView(TextView(context).apply {
            text = spec
            textSize = resources.getDimension(R.dimen.text_sub) / resources.displayMetrics.scaledDensity
            gravity = Gravity.START
            setTextColor(Skin.resolve(context, R.color.accent))
            setPadding(0, dp(6), 0, 0)
        })
    }

    private fun applyNext(next: AudioFx.Config) {
        cfg = next
        AudioFx.apply(cfg)
        syncControls()
    }

    private fun syncControls() {
        val active = cfg.enabled && cfg.modeId != AudioFx.MODE_NORMAL
        b.fxSwitch.isChecked = active
        b.fxStatus.setBackgroundResource(if (active) R.drawable.bg_fx_chip_on else R.drawable.bg_fx_chip)
        b.fxStatusText.setTextColor(Skin.resolve(this, if (active) R.color.accent else R.color.muted))
        b.fxStatusText.text = if (active) "DSP ON" else "DSP OFF"
        modeCards.forEach { (id, card) ->
            val selected = active && id == cfg.modeId
            card.setBackgroundResource(if (selected) R.drawable.bg_fx_chip_on else R.drawable.bg_fx_card)
            (card.getChildAt(0) as TextView).setTextColor(
                Skin.resolve(this, if (selected) R.color.accent else R.color.text_main)
            )
        }
        b.fxVisualizer.setLevels(
            AudioFx.mode(cfg.modeId).gainsTenths,
            AudioFx.bandFreqs(),
            AudioFx.bandRange(),
            active,
        )
    }
}
