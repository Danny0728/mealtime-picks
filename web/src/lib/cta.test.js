import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ctaState } from './cta.js'

test('main button: load failed, then loading, then no platforms, then ready', () => {
  assert.equal(ctaState('error', 0), 'error')
  assert.equal(ctaState('loading', 0), 'loading')
  assert.equal(ctaState('ready', 0), 'noplatforms')
  assert.equal(ctaState('ready', 2), 'ready')
})
