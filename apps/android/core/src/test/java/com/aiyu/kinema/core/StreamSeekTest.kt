package com.aiyu.kinema.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StreamSeekTest {
    // A stream that began at 600 s, played 20 s and holds 60 s: the player sits at 20 s, buffered to 80 s.
    private fun seek(target: Double, seekable: Boolean = true, back: Long = 0) =
        StreamSeek.bufferedTargetMs(target, 600.0, 20_000, 80_000, seekable, back)

    @Test
    fun insideTheBufferJumpsLocally() {
        assertEquals(50_000L, seek(650.0))
        assertEquals(20_000L, seek(620.0))
    }

    @Test
    fun beyondTheBufferOrBeforeTheStreamRestarts() {
        assertNull(seek(700.0))
        assertNull(seek(679.5))
        assertNull(seek(590.0))
    }

    @Test
    fun behindThePlayheadNeedsAKeptBackBuffer() {
        assertNull(seek(610.0))
        assertEquals(10_000L, seek(610.0, back = 15_000))
        assertNull(seek(600.0, back = 15_000))
    }

    @Test
    fun anUnseekableStreamAlwaysRestarts() {
        assertNull(seek(650.0, seekable = false))
    }

    @Test
    fun hlsForReencodesAndH264RemuxOnly() {
        assertTrue(StreamRoute.useHls("transcode", "hevc", hlsOk = true))
        assertTrue(StreamRoute.useHls("remux", "h264", hlsOk = true))
        assertFalse(StreamRoute.useHls("remux", "hevc", hlsOk = true))
        assertFalse(StreamRoute.useHls("direct", "h264", hlsOk = true))
        assertFalse(StreamRoute.useHls("transcode", "h264", hlsOk = false))
    }

    @Test
    fun firstSegmentSkipsTags() {
        val list = "#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:4.000,\n0.ts?audio=1&hevc=false&av1=false\n#EXTINF:4.000,\n1.ts\n"
        assertEquals("0.ts?audio=1&hevc=false&av1=false", StreamRoute.firstSegment(list))
        assertNull(StreamRoute.firstSegment("#EXTM3U\n#EXT-X-ENDLIST\n"))
    }
}
