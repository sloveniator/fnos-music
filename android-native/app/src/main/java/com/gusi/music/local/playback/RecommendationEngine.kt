package com.gusi.music.local.playback

import com.gusi.music.local.db.Database
import kotlin.random.Random

/**
 * 账号个性化推荐与随机推送引擎。
 * 权重来源：账号的喜欢记录（强正向）、不喜欢记录（强负向，显著压制）、歌曲标签与账号标签亲和度。
 * 所有原始记录来自 Database 本地持久化；纯计算逻辑可独立单测。
 */
class RecommendationEngine(
    val liked: Set<Long>,
    val disliked: Set<Long>,
    val tagWeights: Map<String, Double>,
    val trackTags: Map<Long, List<String>>,
    val favoriteBoost: Double = 6.0,
    val dislikeSuppression: Double = 0.02,
    val tagAffinityScale: Double = 0.6,
) {
    /** 单曲推送权重：不喜欢始终硬压制；喜欢显著抬升；标签亲和度做温和调制。 */
    fun weight(trackId: Long): Double {
        if (trackId in disliked) return dislikeSuppression.coerceIn(0.001, 0.2)
        var w = 1.0
        if (trackId in liked) w *= favoriteBoost.coerceIn(1.0, 20.0)
        val affinity = trackTags[trackId].orEmpty().sumOf { tagWeights[it] ?: 0.0 } * tagAffinityScale
        w *= (1.0 + affinity).coerceIn(0.15, 3.5)
        return w.coerceIn(0.001, 60.0)
    }

    fun weights(ids: Iterable<Long>): Map<Long, Double> = ids.distinct().associateWith { weight(it) }

    /** 按权重从候选集合无放回抽取 count 首，用于「为你推荐」与个性化随机歌单。 */
    fun weightedSample(ids: Collection<Long>, count: Int, exclude: Long? = null, random: Random = Random.Default): List<Long> {
        val remaining = ids.distinct().filter { it != exclude }.toMutableList()
        val out = ArrayList<Long>()
        while (out.size < count && remaining.isNotEmpty()) {
            val picked = pickOne(remaining, random = random)
            out += picked
            remaining.remove(picked)
        }
        return out
    }

    /** 加权洗牌：保留全部曲目但让喜欢的更靠前、不喜欢的显著靠后。 */
    fun weightedShuffle(ids: List<Long>, random: Random = Random.Default): List<Long> =
        weightedSample(ids, ids.size, random = random)

    /** 一次加权抽样（可重复抽取同一候选，供播放队列 next 使用）。 */
    fun pickOne(ids: Collection<Long>, exclude: Long? = null, random: Random = Random.Default): Long {
        val candidates = ids.filter { it != exclude }.distinct()
        if (candidates.isEmpty()) return ids.first()
        val ws = candidates.map { weight(it) }
        return sampleByWeights(candidates, ws, random)
    }

    companion object {
        fun fromDatabase(db: Database, accountId: Long = db.activeAccountId(), trackIds: Collection<Long>? = null): RecommendationEngine {
            val liked = db.likedIds(accountId)
            val disliked = db.dislikedIds(accountId)
            val tagWeights = db.tagWeights(accountId)
            val ids = trackIds ?: (liked + disliked + db.allTracks().map { it.id })
            val tags = ids.associateWith { db.ensureTrackTags(it) }
            return RecommendationEngine(
                liked = liked,
                disliked = disliked,
                tagWeights = tagWeights,
                trackTags = tags,
                favoriteBoost = db.getAccountPreference("favorite_boost", "6.0", accountId).toDoubleOrNull() ?: 6.0,
                dislikeSuppression = db.getAccountPreference("dislike_suppression", "0.02", accountId).toDoubleOrNull() ?: 0.02,
                tagAffinityScale = db.getAccountPreference("tag_affinity_scale", "0.6", accountId).toDoubleOrNull() ?: 0.6,
            )
        }

        internal fun sampleByWeights(items: List<Long>, weights: List<Double>, random: Random): Long {
            val safe = weights.map { it.coerceAtLeast(0.000001) }
            val total = safe.sum()
            var r = random.nextDouble(total)
            for (i in items.indices) {
                r -= safe[i]
                if (r <= 0.0) return items[i]
            }
            return items.last()
        }
    }
}
