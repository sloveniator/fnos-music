package com.gusi.music.local.playback

import android.media.audiofx.BassBoost
import android.media.audiofx.DynamicsProcessing
import android.media.audiofx.Equalizer
import android.media.audiofx.PresetReverb
import android.media.audiofx.Virtualizer
import android.os.Build
import com.gusi.music.local.App
import kotlin.math.roundToInt

/**
 * 固定模式 DSP 引擎：把 12 段 EQ、低音增强、3D 声场、混响场景与限幅打包成一键模式，
 * 不再要求用户逐项 DIY。API 28+ 使用 DynamicsProcessing 的 12 段参数 EQ + 限幅器
 * （真实 12 段且可抑制高增益削波），低版本回退系统 Equalizer 并重采样到硬件段数。
 *
 * 切歌无破音的关键：prepare(sessionId) 在起播前仅建效果并写参数（全部禁用态），
 * activate() 在音频淡入开始时启用，suspend() 在旧播放器释放前先关闭并释放效果，
 * PlaybackService 配合 0→1 音量淡入避免效果瞬态跳变。
 */
object AudioFx {

    const val BAND_COUNT = 12
    /** 12 段显式中心频率（Hz），覆盖次低频到空气感高频。 */
    val BAND_HZ = intArrayOf(50, 100, 180, 300, 500, 850, 1400, 2300, 3800, 6200, 10000, 15000)

    data class SoundMode(
        val id: String,
        val name: String,
        val subtitle: String,
        /** 12 段增益，单位 dB，与 BAND_HZ 一一对应。 */
        val gainsDb: FloatArray,
        val bass: Int,      // 0..1000
        val virtual: Int,   // 0..1000
        val reverb: Short,  // PresetReverb.PRESET_*
        val limiter: Boolean,
    ) {
        /** 与可视化层兼容的 0.1 dB 单位数组。 */
        val gainsTenths: IntArray get() = gainsDb.map { (it * 10).roundToInt() }.toIntArray()
    }

    data class Config(
        val enabled: Boolean = false,
        val modeId: String = MODE_NORMAL,
    )

    const val MODE_NORMAL = "normal"

    val MODES: List<SoundMode> = listOf(
        SoundMode("normal", "原声直通", "旁路与母带一致，不加任何修饰",
            floatArrayOf(0f, 0f, 0f, 0f, 0f, 0f, 0f, 0f, 0f, 0f, 0f, 0f),
            0, 0, PresetReverb.PRESET_NONE, false),
        SoundMode("vocal", "人声清晰", "收敛浑浊中低频、抬升人声与齿音，适合流行和播唱",
            floatArrayOf(0f, 0f, -1f, -1.5f, 0f, 1f, 2.5f, 3f, 2.5f, 1f, 0.5f, 0f),
            0, 180, PresetReverb.PRESET_SMALLROOM, true),
        SoundMode("pop", "流行律动", "饱满低频与通透高频，日常流行、华语首选",
            floatArrayOf(3f, 3f, 1f, -1f, -1f, 0f, 1f, 2f, 2f, 2.5f, 3f, 3f),
            320, 300, PresetReverb.PRESET_SMALLROOM, true),
        SoundMode("bass", "重低音电子", "下潜有力、鼓点干净，适合 EDM / 嘻哈 / 电子",
            floatArrayOf(5f, 5f, 3f, 0f, -1.5f, -1f, 0f, 0.5f, 1.5f, 2f, 3f, 3f),
            680, 420, PresetReverb.PRESET_MEDIUMROOM, true),
        SoundMode("rock", "摇滚现场", "吉他颗粒感与乐队包围感，适合摇滚、金属、Live",
            floatArrayOf(3f, 2.5f, 1f, -1.5f, -1f, 0f, 1.5f, 2.5f, 3f, 3f, 2.5f, 2f),
            400, 620, PresetReverb.PRESET_MEDIUMHALL, true),
        SoundMode("classical", "古典音乐厅", "自然残响与弦乐层次，适合交响、室内乐、原声",
            floatArrayOf(1.5f, 1.5f, 1f, 0f, -0.5f, 0f, 0.5f, 1f, 1.5f, 2f, 2.5f, 2.5f),
            120, 520, PresetReverb.PRESET_LARGEHALL, false),
        SoundMode("jazz", "爵士酒馆", "温润低频、细腻铜管，近距离小空间氛围",
            floatArrayOf(2f, 2f, 1f, -0.5f, -1f, 0.5f, 1.5f, 2f, 2f, 2f, 2f, 1.5f),
            220, 380, PresetReverb.PRESET_SMALLROOM, true),
        SoundMode("spatial", "沉浸空间", "最大声场展宽与厅堂包裹，建议耳机聆听",
            floatArrayOf(2f, 2f, 1f, 0f, 0f, 0.5f, 1f, 1.5f, 2f, 3f, 3.5f, 3.5f),
            260, 950, PresetReverb.PRESET_LARGEHALL, true),
        SoundMode("podcast", "播客有声", "削弱低频轰鸣、强化语音可懂度，适合有声书与播客",
            floatArrayOf(-7f, -5f, -3f, -1f, 1f, 2.5f, 3.5f, 4f, 3.5f, 2f, 0f, -1f),
            0, 0, PresetReverb.PRESET_NONE, true),
    )

    private const val KEY_ENABLED = "audio_fx_enabled"
    private const val KEY_MODE = "audio_fx_mode"
    private const val LEGACY_KEY_PRESET = "audio_fx_preset"

    private var sessionId = 0
    private var dp: DynamicsProcessing? = null
    private var eq: Equalizer? = null
    private var bassBoost: BassBoost? = null
    private var presetReverb: PresetReverb? = null
    private var virtualizer: Virtualizer? = null

    fun mode(id: String): SoundMode = MODES.firstOrNull { it.id == id } ?: MODES.first()

    fun load(): Config {
        val enabled = App.db.getSetting(KEY_ENABLED, "0") == "1"
        val raw = App.db.getSetting(KEY_MODE, "")
        val modeId = when {
            raw.isNotEmpty() && MODES.any { it.id == raw } -> raw
            // 从旧版预设名平滑迁移到固定模式，避免升级后设置失效
            enabled && App.db.getSetting(LEGACY_KEY_PRESET, "原声") !in listOf("原声", "自定义") -> "pop"
            else -> MODE_NORMAL
        }
        return Config(enabled = enabled, modeId = modeId)
    }

    fun save(config: Config) {
        App.db.setSetting(KEY_ENABLED, if (config.enabled) "1" else "0")
        App.db.setSetting(KEY_MODE, config.modeId)
    }

    /** 始终返回 12 段目标频率，供可视化曲线绘制。 */
    fun bandFreqs(): IntArray = BAND_HZ.copyOf()

    /** 与可视化层兼容的 0.1 dB 增益范围（±15 dB）。 */
    fun bandRange(): IntArray = intArrayOf(-150, 150)

    /** 纯逻辑：把目标 12 段增益按最近中心频率重采样到硬件 EQ 段数。 */
    fun resampleGains(hardwareFreqs: IntArray, targetDb: FloatArray): FloatArray =
        hardwareFreqs.map { hz ->
            var best = 0
            var bestDist = Int.MAX_VALUE
            BAND_HZ.forEachIndexed { i, f ->
                val d = kotlin.math.abs(f - hz)
                if (d < bestDist) { bestDist = d; best = i }
            }
            targetDb.getOrElse(best) { 0f }
        }.toFloatArray()

    /** 起播前在禁用态建立效果并写好参数，避免启用瞬态与首帧音频叠加。 */
    @Synchronized
    fun prepare(newSessionId: Int) {
        suspend()
        if (newSessionId <= 0) return
        sessionId = newSessionId
        ensureEffects()
        writeParams(mode(load().modeId))
    }

    /** mp.start() 之后调用，按持久化开关启用效果。 */
    @Synchronized
    fun activate() {
        if (sessionId <= 0) return
        ensureEffects()
        writeParams(mode(load().modeId))
        setEffectsEnabled(load().enabled)
    }

    /** 实时切换模式或开关：仅改参数并平滑限幅，不重建效果实例。 */
    @Synchronized
    fun apply(config: Config) {
        save(config)
        if (sessionId <= 0) return
        ensureEffects()
        writeParams(mode(config.modeId))
        setEffectsEnabled(config.enabled)
    }

    /** 旧播放器释放前调用：先显式关闭再 release，清掉混响尾音与效果瞬态。 */
    @Synchronized
    fun suspend() {
        setEffectsEnabled(false)
        listOf<android.media.audiofx.AudioEffect?>(dp, eq, bassBoost, presetReverb, virtualizer).forEach { fx ->
            try { fx?.release() } catch (_: Exception) { }
        }
        dp = null
        eq = null
        bassBoost = null
        presetReverb = null
        virtualizer = null
        sessionId = 0
    }

    private fun ensureEffects() {
        if (sessionId <= 0) return
        try {
            if (Build.VERSION.SDK_INT >= 28 && dp == null) {
                // 信号链：12 段 PreEQ（精细音色）→ 4 段 MBC（空间动态压缩）→ Limiter（峰值保护）
                val cfg = DynamicsProcessing.Config.Builder(
                    DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
                    2, true, BAND_COUNT, true, 4, false, 0, true,
                ).build()
                dp = DynamicsProcessing(0, sessionId, cfg).apply { setEnabled(false) }
            } else if (Build.VERSION.SDK_INT < 28 && eq == null) {
                eq = Equalizer(0, sessionId).apply { enabled = false }
            }
        } catch (_: Exception) { dp = null; eq = null }
        try { if (bassBoost == null) bassBoost = BassBoost(0, sessionId).apply { enabled = false } } catch (_: Exception) { }
        try { if (presetReverb == null) presetReverb = PresetReverb(0, sessionId).apply { enabled = false } } catch (_: Exception) { }
        try { if (virtualizer == null) virtualizer = Virtualizer(0, sessionId).apply { enabled = false } } catch (_: Exception) { }
    }

    private fun writeParams(m: SoundMode) {
        dp?.let { processor ->
            try {
                for (ch in 0 until 2) {
                    for (i in 0 until BAND_COUNT) {
                        processor.getPreEqBandByChannelIndex(ch, i).apply {
                            setEnabled(true)
                            setCutoffFrequency(BAND_HZ[i].toFloat())
                            setGain(m.gainsDb[i])
                        }
                    }
                    // 4 段动态压缩让低频鼓点与声场起伏更明显，同时避免大增益削波
                    val mbcThresholds = floatArrayOf(-24f, -20f, -18f, -16f)
                    for (i in 0 until 4) {
                        processor.getMbcBandByChannelIndex(ch, i).apply {
                            setEnabled(m.id != MODE_NORMAL)
                            setCutoffFrequency(floatArrayOf(200f, 800f, 2600f, 8000f)[i])
                            setThreshold(mbcThresholds[i])
                            setRatio(2.5f)
                            setAttackTime(12f)
                            setReleaseTime(160f)
                            setKneeWidth(6f)
                        }
                    }
                    processor.getLimiterByChannelIndex(ch).apply {
                        setEnabled(m.limiter)
                        if (m.limiter) {
                            setThreshold(-1.5f)
                            setRatio(12f)
                            setAttackTime(5f)
                            setReleaseTime(60f)
                        }
                    }
                }
            } catch (_: Exception) { }
        }
        eq?.let { e ->
            try {
                val range = e.bandLevelRange
                val hwFreqs = (0 until e.numberOfBands).map { e.getCenterFreq(it.toShort()) / 1000 }.toIntArray()
                val gains = resampleGains(hwFreqs, m.gainsDb)
                for (i in hwFreqs.indices) {
                    val mb = (gains[i] * 100).roundToInt().coerceIn(range[0].toInt(), range[1].toInt())
                    e.setBandLevel(i.toShort(), mb.toShort())
                }
            } catch (_: Exception) { }
        }
        bassBoost?.let { b ->
            try { if (b.strengthSupported) b.setStrength(m.bass.coerceIn(0, 1000).toShort()) } catch (_: Exception) { }
        }
        presetReverb?.let { r ->
            try { r.preset = m.reverb } catch (_: Exception) { }
        }
        virtualizer?.let { v ->
            try { if (v.strengthSupported) v.setStrength(m.virtual.coerceIn(0, 1000).toShort()) } catch (_: Exception) { }
        }
    }

    private fun setEffectsEnabled(on: Boolean) {
        val m = mode(load().modeId)
        val active = on && m.id != MODE_NORMAL
        try { dp?.setEnabled(active) } catch (_: Exception) { }
        try { eq?.enabled = active } catch (_: Exception) { }
        try { bassBoost?.enabled = active && m.bass > 0 } catch (_: Exception) { }
        try { presetReverb?.enabled = active && m.reverb != PresetReverb.PRESET_NONE } catch (_: Exception) { }
        try { virtualizer?.enabled = active && m.virtual > 0 } catch (_: Exception) { }
    }
}
