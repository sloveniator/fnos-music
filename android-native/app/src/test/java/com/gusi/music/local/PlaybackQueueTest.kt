package com.gusi.music.local

import com.gusi.music.local.model.PlayMode
import com.gusi.music.local.playback.PlaybackQueue
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PlaybackQueueTest {

    @Test
    fun sequentialWrapsOnlyOnManualNext() {
        val q = PlaybackQueue(mutableListOf(1, 2, 3), 0, PlayMode.SEQUENTIAL)
        assertEquals(2L, q.next(true))
        assertEquals(3L, q.next(true))
        assertNull(q.next(true))
        assertEquals(1L, q.next(false))
        assertEquals(3L, q.prev())
    }

    @Test
    fun loopOneRepeatsOnAutoAdvance() {
        val q = PlaybackQueue(mutableListOf(10, 20), 1, PlayMode.LOOP_ONE)
        assertEquals(20L, q.next(true))
        assertEquals(20L, q.next(true))
        assertEquals(10L, q.next(false))
    }

    @Test
    fun shuffleNeverRepeatsCurrent() {
        val q = PlaybackQueue(mutableListOf(1, 2, 3, 4, 5), 0, PlayMode.SHUFFLE)
        repeat(30) {
            val before = q.currentId
            val next = q.next(true)!!
            assert(next != before) { "随机播放不应连续重复同一首" }
        }
    }

    @Test
    fun appendAndRemoveKeepIndexValid() {
        val q = PlaybackQueue(mutableListOf(1, 2, 3), 1, PlayMode.SEQUENTIAL)
        q.add(listOf(2, 4))
        assertEquals(listOf(1L, 2L, 3L, 4L), q.ids)
        q.removeAt(0)
        assertEquals(2L, q.currentId)
        q.removeAt(0)
        assertEquals(3L, q.currentId)
        q.removeAt(0); q.removeAt(0)
        assertNull(q.currentId)
    }
}
