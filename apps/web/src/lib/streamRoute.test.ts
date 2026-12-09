import assert from 'node:assert/strict'
import { test } from 'node:test'
import { firstSegment, hlsSupport, usesHls } from './streamRoute.ts'

test('usesHls takes re-encodes and H.264 remuxes only', () => {
  assert.equal(usesHls('transcode', 'hevc', true), true)
  assert.equal(usesHls('remux', 'h264', true), true)
  assert.equal(usesHls('remux', 'hevc', true), false)
  assert.equal(usesHls('direct', 'h264', true), false)
  assert.equal(usesHls('transcode', 'h264', false), false)
})

test('firstSegment skips tags', () => {
  const list = '#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:4.000,\n0.ts?audio=1&hevc=false&av1=false\n#EXTINF:4.000,\n1.ts?a\n'
  assert.equal(firstSegment(list), '0.ts?audio=1&hevc=false&av1=false')
  assert.equal(firstSegment('#EXTM3U\n#EXT-X-ENDLIST\n'), null)
})

test('hlsSupport prefers Media Source, then the element itself', () => {
  assert.equal(hlsSupport(true, true), 'mse')
  assert.equal(hlsSupport(false, true), 'native')
  assert.equal(hlsSupport(false, false), null)
})
