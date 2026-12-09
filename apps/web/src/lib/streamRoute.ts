/**
 * HLS segments for a re-encode (always H.264) and for a remux of H.264: a dropped request retries one segment and a
 * seek reuses what the server already cut, where the progressive pipe had to start over. A remux of HEVC, VP9 or AV1
 * stays on the pipe: the segments are MPEG-TS, which cannot carry VP9, and HEVC in TS is untested. `hlsOk` goes false
 * once HLS failed for a title, or where the browser has no Media Source.
 */
export function usesHls(mode: 'direct' | 'remux' | 'transcode', videoCodec: string | null | undefined, hlsOk: boolean) {
  return hlsOk && (mode === 'transcode' || (mode === 'remux' && videoCodec === 'h264'))
}

/** The first segment's URI in an HLS playlist (relative to the playlist), or null when it lists none. */
export function firstSegment(playlist: string): string | null {
  return playlist.split('\n').map((l) => l.trim()).find((l) => l !== '' && !l.startsWith('#')) ?? null
}

/**
 * How this browser plays HLS: hls.js over Media Source ('mse'; iOS 17.1+ has only ManagedMediaSource, which hls.js
 * uses too), the `<video>` element itself ('native': older iOS Safari, no Media Source at all), or not at all.
 */
export function hlsSupport(hasMediaSource: boolean, canPlayNativeHls: boolean): 'mse' | 'native' | null {
  if (hasMediaSource) return 'mse'
  return canPlayNativeHls ? 'native' : null
}
