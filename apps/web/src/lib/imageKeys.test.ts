import assert from 'node:assert/strict'
import { test } from 'node:test'
import { smallerPoster } from './imageKeys.ts'

test('a w500 TMDB poster has a w185 copy', () => assert.equal(smallerPoster('w500/abc.jpg'), '/api/images/w185/abc.jpg'))
test('other art has none', () => {
  assert.equal(smallerPoster('w300/abc.jpg'), null)
  assert.equal(smallerPoster('tvmaze/abc.jpg'), null)
  assert.equal(smallerPoster(null), null)
})
