package com.gusi.music.local.ui

import android.graphics.Typeface
import android.os.Bundle
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.gusi.music.local.R
import com.gusi.music.local.databinding.ActivityAudioFxBinding
import com.gusi.music.local.playback.AudioFx

/** 科技感音效面板：实时频谱、发光预设矩阵、刻度化 EQ 与空间声场，配置实时持久化。 */
class AudioFxActivity : AppCompatActivity() {

    private lateinit var b: ActivityAudioFxBinding
    private var cfg = AudioFx.load()
    private val presets = mutableListOf<Pair<String, TextView>>()
    private val bands = mutableListOf<Pair<SeekBar, TextView>>()
    private val reverbs = mutableListOf<Pair<Short, TextView>>()
    private var bassBar: SeekBar? = null
    private var bassVal: TextView? = null
    private var virtualBar: SeekBar? = null
    private var virtualVal: TextView? = null

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        Skin.apply(this)
        super.onCreate(savedInstanceState)
        Fullscreen.apply(this)
        b = ActivityAudioFxBinding.inflate(layoutInflater)
        setContentView(b.root)
        val freqs = AudioFx.bandFreqs()
        val range = AudioFx.bandRange()
        val minLevel = range[0]
        val span = (range[1] - minLevel).coerceAtLeast(1)

        fun caption(text: String, top: Int = 12): TextView = TextView(this).apply {
            this.text = text
            textSize = 11.5f
            setTextColor(Skin.resolve(context, R.color.accent))
            typeface = Typeface.DEFAULT_BOLD
            layoutParams = LinearLayoutCompatParams(topMargin = dp(top))
        }

        fun chip(label: String, onClick: () -> Unit): TextView = TextView(this).apply {
            this.text = label
            textSize = 13f
            gravity = Gravity.CENTER
            isClickable = true
            setPadding(dp(8), dp(10), dp(8), dp(10))
            layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f)
            setOnClickListener { onClick() }
        }

        fun slider(label: String, max: Int, progress: Int, onChange: (Int) -> Unit):
                Pair<LinearLayout, Pair<SeekBar, TextView>> {
            val value = TextView(this).apply {
                textSize = 12f
                setTypeface(Typeface.MONOSPACE, Typeface.BOLD)
                setTextColor(Skin.resolve(context, R.color.accent))
                gravity = Gravity.END
                layoutParams = LinearLayout.LayoutParams(dp(70), LinearLayout.LayoutParams.WRAP_CONTENT)
            }
            val bar = SeekBar(this).apply {
                this.max = max
                this.progress = progress
                thumb = getDrawable(R.drawable.bg_fx_thumb)
                progressTintList = android.content.res.ColorStateList.valueOf(Skin.resolve(context, R.color.accent))
                setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                    override fun onProgressChanged(sb: SeekBar?, p: Int, fromUser: Boolean) {
                        if (fromUser) onChange(p)
                    }
                    override fun onStartTrackingTouch(sb: SeekBar?) = Unit
                    override fun onStopTrackingTouch(sb: SeekBar?) = Unit
                })
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            }
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                addView(TextView(context).apply {
                    text = label
                    textSize = 12.5f
                    setTextColor(getColor(R.color.text_main))
                    layoutParams = LinearLayout.LayoutParams(dp(72), LinearLayout.LayoutParams.WRAP_CONTENT)
                })
                addView(bar)
                addView(value)
            }
            return row to (bar to value)
        }

        // 预设 2 列矩阵
        AudioFx.PRESETS.chunked(2).forEach { pair ->
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = dp(8) }
            }
            pair.forEach { p ->
                val v = chip(p.name) {
                    applyNext(AudioFx.Config(
                        enabled = true, preset = p.name, bands = p.gains.copyOf(),
                        bass = p.bass, reverb = p.reverb, virtual = p.virtual,
                    ))
                }
                presets.add(p.name to v)
                row.addView(v)
                if (pair.size == 1) {
                    row.addView(android.view.View(row.context).apply {
                        layoutParams = LinearLayout.LayoutParams(0, 1, 1f)
                    })
                }
            }
            b.fxPresets.addView(row)
        }

        // 5 段 EQ
        freqs.forEachIndexed { i, hz ->
            val (row, pair) = slider("${hz}Hz", span, cfg.bands.getOrElse(i) { 0 } - minLevel) { p ->
                val updated = cfg.bands.copyOf()
                updated[i] = (p + minLevel).coerceIn(minLevel, range[1])
                applyNext(cfg.copy(enabled = true, preset = AudioFx.PRESET_CUSTOM, bands = updated))
            }
            bands.add(pair)
            b.fxBands.addView(row.apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { if (i > 0) topMargin = dp(10) }
            })
        }

        // 低音 / 环绕
        slider("低音增强", 1000, cfg.bass) { p ->
            applyNext(cfg.copy(enabled = true, bass = p))
        }.also { (row, pair) ->
            bassBar = pair.first; bassVal = pair.second
            b.fxSpatial.addView(row)
        }
        slider("3D 环绕", 1000, cfg.virtual) { p ->
            applyNext(cfg.copy(enabled = true, virtual = p))
        }.also { (row, pair) ->
            virtualBar = pair.first; virtualVal = pair.second
            b.fxSpatial.addView(row.apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = dp(10) }
            })
        }

        // 混响场景
        AudioFx.REVERB_OPTIONS.chunked(2).forEach { pair ->
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = dp(8) }
            }
            pair.forEach { (name, preset) ->
                val v = chip(name) { applyNext(cfg.copy(enabled = true, reverb = preset)) }
                reverbs.add(preset to v)
                row.addView(v)
                if (pair.size == 1) {
                    row.addView(android.view.View(row.context).apply {
                        layoutParams = LinearLayout.LayoutParams(0, 1, 1f)
                    })
                }
            }
            b.fxReverb.addView(row)
        }

        b.fxSwitch.isChecked = cfg.enabled
        b.fxSwitch.setOnCheckedChangeListener { _, checked -> applyNext(cfg.copy(enabled = checked)) }
        b.fxVisualizer.setLevels(cfg.bands, freqs, range, cfg.enabled)
        syncControls()

        b.fxClose.setOnClickListener { finish() }
        b.fxDone.setOnClickListener { AudioFx.apply(cfg); finish() }
        b.fxReset.setOnClickListener { applyNext(AudioFx.Config()) }
    }

    private fun LinearLayoutCompatParams(topMargin: Int): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { this.topMargin = topMargin }

    private fun applyNext(next: AudioFx.Config) {
        cfg = next
        AudioFx.apply(cfg)
        syncControls()
    }

    private fun syncControls() {
        b.fxSwitch.isChecked = cfg.enabled
        b.fxStatus.setBackgroundResource(if (cfg.enabled) R.drawable.bg_fx_chip_on else R.drawable.bg_fx_chip)
        b.fxStatusText.setTextColor(Skin.resolve(this, if (cfg.enabled) R.color.accent else R.color.muted))
        b.fxStatusText.text = if (cfg.enabled) "DSP ON" else "DSP OFF"
        val range = AudioFx.bandRange()
        val minLevel = range[0]
        bands.forEachIndexed { i, (bar, value) ->
            val level = cfg.bands.getOrElse(i) { 0 }
            bar.progress = level - minLevel
            value.text = "${if (level > 0) "+" else ""}${level / 10}.${kotlin.math.abs(level) % 10} dB"
        }
        bassBar?.progress = cfg.bass
        bassVal?.text = "${cfg.bass / 10}%"
        virtualBar?.progress = cfg.virtual
        virtualVal?.text = "${cfg.virtual / 10}%"
        presets.forEach { (name, view) -> styleChip(view, cfg.enabled && name == cfg.preset) }
        reverbs.forEach { (preset, view) -> styleChip(view, cfg.enabled && preset == cfg.reverb) }
        b.fxVisualizer.setLevels(cfg.bands, AudioFx.bandFreqs(), range, cfg.enabled)
    }

    private fun styleChip(view: TextView, selected: Boolean) {
        view.setTextColor(Skin.resolve(this, if (selected) R.color.accent else R.color.text_main))
        view.setBackgroundResource(if (selected) R.drawable.bg_fx_chip_on else R.drawable.bg_fx_chip)
        view.typeface = if (selected) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
    }
}
