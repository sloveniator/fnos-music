package com.gusi.music.local.playback

import android.media.audiofx.BassBoost
import android.media.audiofx.Equalizer
import android.media.audiofx.PresetReverb
import android.media.audiofx.Virtualizer
import com.gusi.music.local.App

/**
 * 音效引擎：基于系统 android.media.audiofx，按 MediaPlayer 的 audioSessionId 绑定。
 * 预设曲线覆盖常见听感；手动调整 5 段 EQ、低音增强、预设混响与环绕强度，配置持久化到本地设置。
 */
object AudioFx {

    data class Config(
        val enabled: Boolean = false,
        val preset: String = PRESET_NORMAL,
        val bands: IntArray = IntArray(5), // 单位 0.1 dB
        val bass: Int = 0,                 // 0..1000
        val reverb: Short = PresetReverb.PRESET_NONE,
        val virtual: Int = 0               // 0..1000
    )

    data class Preset(
        val name: String,
        val gains: IntArray,
        val bass: Int,
        val reverb: Short,
        val virtual: Int
    )

    const val PRESET_NORMAL = "原声"
    const val PRESET_CUSTOM = "自定义"

    val DEFAULT_BAND_HZ = intArrayOf(60, 230, 910, 3600, 14000)

    val PRESETS: List<Preset> = listOf(
        Preset(PRESET_NORMAL, intArrayOf(0, 0, 0, 0, 0), 0, PresetReverb.PRESET_NONE, 0),
        Preset("流行", intArrayOf(20, 10, 0, 10, 20), 120, PresetReverb.PRESET_SMALLROOM, 150),
        Preset("摇滚", intArrayOf(40, 20, -10, 20, 40), 260, PresetReverb.PRESET_SMALLROOM, 200),
        Preset("古典", intArrayOf(30, 10, -10, 10, 30), 60, PresetReverb.PRESET_LARGEROOM, 300),
        Preset("爵士", intArrayOf(20, 10, 0, 10, 20), 100, PresetReverb.PRESET_SMALLROOM, 250),
        Preset("电子舞曲", intArrayOf(50, 30, 0, 20, 40), 400, PresetReverb.PRESET_MEDIUMROOM, 220),
        Preset("嘻哈", intArrayOf(50, 30, -10, 10, 20), 450, PresetReverb.PRESET_SMALLROOM, 150),
        Preset("民谣", intArrayOf(20, 10, 0, 10, 10), 80, PresetReverb.PRESET_SMALLROOM, 200),
        Preset("重金属", intArrayOf(40, 20, -20, 20, 40), 320, PresetReverb.PRESET_MEDIUMHALL, 200),
        Preset("重低音", intArrayOf(70, 40, 0, 0, 10), 700, PresetReverb.PRESET_NONE, 0),
        Preset("人声增强", intArrayOf(0, 10, 30, 30, 10), 0, PresetReverb.PRESET_SMALLROOM, 150),
        Preset("演唱会", intArrayOf(30, 20, -10, 20, 30), 200, PresetReverb.PRESET_LARGEHALL, 450),
        Preset("大厅混响", intArrayOf(10, 10, 0, 10, 10), 100, PresetReverb.PRESET_LARGEHALL, 350),
        Preset("3D 环绕", intArrayOf(20, 10, 0, 10, 20), 200, PresetReverb.PRESET_MEDIUMHALL, 900)
    )

    val REVERB_OPTIONS: List<Pair<String, Short>> = listOf(
        "关闭" to PresetReverb.PRESET_NONE,
        "小房间" to PresetReverb.PRESET_SMALLROOM,
        "中房间" to PresetReverb.PRESET_MEDIUMROOM,
        "大房间" to PresetReverb.PRESET_LARGEROOM,
        "中厅" to PresetReverb.PRESET_MEDIUMHALL,
        "大厅" to PresetReverb.PRESET_LARGEHALL,
        "金属板" to PresetReverb.PRESET_PLATE
    )

    private const val KEY_ENABLED = "audio_fx_enabled"
    private const val KEY_PRESET = "audio_fx_preset"
    private const val KEY_BANDS = "audio_fx_bands"
    private const val KEY_BASS = "audio_fx_bass"
    private const val KEY_REVERB = "audio_fx_reverb"
    private const val KEY_VIRTUAL = "audio_fx_virtual"

    private var eq: Equalizer? = null
    private var bassBoost: BassBoost? = null
    private var presetReverb: PresetReverb? = null
    private var virtualizer: Virtualizer? = null

    fun preset(name: String): Preset? = PRESETS.firstOrNull { it.name == name }

    fun load(): Config = Config(
        enabled = App.db.getSetting(KEY_ENABLED, "0") == "1",
        preset = App.db.getSetting(KEY_PRESET, PRESET_NORMAL),
        bands = App.db.getSetting(KEY_BANDS, "0,0,0,0,0").split(',')
            .mapNotNull { it.trim().toIntOrNull() }
            .takeIf { it.size == 5 }?.toIntArray() ?: IntArray(5),
        bass = App.db.getSetting(KEY_BASS, "0").toIntOrNull()?.coerceIn(0, 1000) ?: 0,
        reverb = App.db.getSetting(KEY_REVERB, "0").toShortOrNull()
            ?.takeIf { REVERB_OPTIONS.any { opt -> opt.second == it } } ?: PresetReverb.PRESET_NONE,
        virtual = App.db.getSetting(KEY_VIRTUAL, "0").toIntOrNull()?.coerceIn(0, 1000) ?: 0
    )

    fun save(config: Config) {
        App.db.setSetting(KEY_ENABLED, if (config.enabled) "1" else "0")
        App.db.setSetting(KEY_PRESET, config.preset)
        App.db.setSetting(KEY_BANDS, config.bands.joinToString(","))
        App.db.setSetting(KEY_BASS, config.bass.toString())
        App.db.setSetting(KEY_REVERB, config.reverb.toString())
        App.db.setSetting(KEY_VIRTUAL, config.virtual.toString())
    }

    /** 当前设备 EQ 频段中心频率（Hz），不支持时返回默认 5 段标签。 */
    fun bandFreqs(): IntArray = eq?.let { e ->
        (0 until e.numberOfBands).map { e.getCenterFreq(it.toShort()) / 1000 }.toIntArray()
    } ?: DEFAULT_BAND_HZ.copyOf()

    /**
     * 频段增益范围，统一换算为 0.1 dB 单位（与 Config.bands 一致）。
     * android.media.audiofx.Equalizer.bandLevelRange 返回毫贝（mB），1 dB = 100 mB = 10 个 0.1 dB 单位。
     */
    fun bandRange(): IntArray = eq?.bandLevelRange?.let { intArrayOf(it[0].toInt() / 10, it[1].toInt() / 10) }
        ?: intArrayOf(-150, 150)

    @Synchronized
    fun attach(sessionId: Int) {
        detach()
        if (sessionId <= 0) return
        try { eq = Equalizer(0, sessionId) } catch (_: Exception) { eq = null }
        try { bassBoost = BassBoost(0, sessionId) } catch (_: Exception) { bassBoost = null }
        try { presetReverb = PresetReverb(0, sessionId) } catch (_: Exception) { presetReverb = null }
        try { virtualizer = Virtualizer(0, sessionId) } catch (_: Exception) { virtualizer = null }
        apply(load())
    }

    /** 仅更新持久化配置；若已有活动音频会话则实时生效。 */
    @Synchronized
    fun apply(config: Config) {
        save(config)
        if (!config.enabled) {
            eq?.enabled = false
            bassBoost?.enabled = false
            presetReverb?.enabled = false
            virtualizer?.enabled = false
            return
        }
        eq?.let { e ->
            try {
                val range = e.bandLevelRange
                val count = e.numberOfBands
                for (i in 0 until count) {
                    val src = config.bands[(i * config.bands.size / count).coerceIn(0, config.bands.size - 1)]
                    // bands 为 0.1 dB，Equalizer.setBandLevel 要求毫贝（mB），故 ×10
                    val levelMb = (src * 10).coerceIn(range[0].toInt(), range[1].toInt())
                    e.setBandLevel(i.toShort(), levelMb.toShort())
                }
                e.enabled = true
            } catch (_: Exception) { }
        }
        bassBoost?.let { b ->
            try {
                if (b.strengthSupported) b.setStrength(config.bass.coerceIn(0, 1000).toShort())
                b.enabled = config.bass > 0
            } catch (_: Exception) { }
        }
        presetReverb?.let { r ->
            try {
                r.preset = config.reverb
                r.enabled = config.reverb != PresetReverb.PRESET_NONE
            } catch (_: Exception) { }
        }
        virtualizer?.let { v ->
            try {
                if (v.strengthSupported) v.setStrength(config.virtual.coerceIn(0, 1000).toShort())
                v.enabled = config.virtual > 0
            } catch (_: Exception) { }
        }
    }

    @Synchronized
    fun detach() {
        listOf(eq, bassBoost, presetReverb, virtualizer).forEach { fx ->
            try { fx?.enabled = false; fx?.release() } catch (_: Exception) { }
        }
        eq = null
        bassBoost = null
        presetReverb = null
        virtualizer = null
    }
}
