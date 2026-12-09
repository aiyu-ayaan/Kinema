package com.aiyu.kinema.core

/**
 * Seeking inside a remux or transcode stream. The stream starts at `offsetS` of the title, so the title time
 * `targetS` sits at `targetS - offsetS` in the player. When that position is already buffered the player can jump
 * there and the server keeps its ffmpeg running; otherwise the caller restarts the stream at the target.
 */
object StreamSeek {
    /**
     * The position to seek to in the player (ms), or null when the stream has to restart.
     *
     * [seekable] is what the player reports for the loaded stream: ExoPlayer maps every seek in a stream it cannot
     * seek to t=0, so an unseekable one must always restart. [backBufferMs] is how much already-played media the
     * player keeps behind [positionMs]; [marginMs] stays clear of the buffer's end so a seek never lands on data
     * that has not arrived yet.
     */
    fun bufferedTargetMs(
        targetS: Double,
        offsetS: Double,
        positionMs: Long,
        bufferedMs: Long,
        seekable: Boolean,
        backBufferMs: Long = 0,
        marginMs: Long = 1_000,
    ): Long? {
        if (!seekable) return null
        val local = ((targetS - offsetS) * 1000).toLong()
        val from = (positionMs - backBufferMs).coerceAtLeast(0)
        val to = bufferedMs - marginMs
        return if (local in from..to) local else null
    }
}

/** Which stream a plan plays from. */
object StreamRoute {
    /**
     * HLS segments for a re-encode (always H.264) and for a remux of H.264: a dropped connection retries one segment
     * and a seek reuses what the server already cut, where the pipe had to start over. A remux of HEVC, VP9 or AV1
     * stays on the pipe: the segments are MPEG-TS, which cannot carry VP9, and HEVC in TS is untested. [hlsOk] goes
     * false once HLS failed for this title.
     */
    fun useHls(mode: String, videoCodec: String?, hlsOk: Boolean): Boolean =
        hlsOk && (mode == "transcode" || (mode == "remux" && videoCodec == "h264"))

    /** The first segment's URI in an HLS playlist (relative to the playlist), or null when it lists none. */
    fun firstSegment(playlist: String): String? =
        playlist.lineSequence().map { it.trim() }.firstOrNull { it.isNotEmpty() && !it.startsWith("#") }
}
