import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  FREE_MAX_BIO_LINKS,
  canClaimAgencySlug,
  formatPassCodeFromBytes,
  hasAgencyFeatures,
  hasProFeatures,
  isCodeExpired,
  isPassUsable,
  normalizeAccessCode,
} from './access.ts'

describe('access tiers and pass codes', () => {
  it('normalizes and formats QDR-XXXX-XXXX pass codes', () => {
    assert.equal(normalizeAccessCode('  qdr-ab12-cd34 '), 'QDR-AB12-CD34')
    const code = formatPassCodeFromBytes(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]))
    assert.match(code, /^QDR-[A-Z0-9]{4}-[A-Z0-9]{4}$/)
  })

  it('checks expiration and active flags accurately', () => {
    const now = 1_700_000_000_000
    assert.equal(isCodeExpired({ expiresAt: null }, now), false)
    assert.equal(isCodeExpired({ expiresAt: now + 10_000 }, now), false)
    assert.equal(isCodeExpired({ expiresAt: now - 1 }, now), true)

    assert.equal(isPassUsable({ active: true, expiresAt: now + 1000 }, now), true)
    assert.equal(isPassUsable({ active: false, expiresAt: now + 1000 }, now), false)
    assert.equal(isPassUsable({ active: true, expiresAt: now - 1000 }, now), false)
  })

  it('grants feature entitlements by tier', () => {
    assert.equal(FREE_MAX_BIO_LINKS, 3)
    assert.equal(hasProFeatures('free'), false)
    assert.equal(hasProFeatures('pro'), true)
    assert.equal(hasProFeatures('agency'), true)
    assert.equal(hasProFeatures('admin'), true)

    assert.equal(hasAgencyFeatures('free'), false)
    assert.equal(hasAgencyFeatures('pro'), false)
    assert.equal(hasAgencyFeatures('agency'), true)
    assert.equal(hasAgencyFeatures('admin'), true)
  })

  it('enforces Agency maxPages quota while allowing updates to owned slugs', () => {
    const owned = ['client-a', 'client-b']
    assert.equal(canClaimAgencySlug('agency', owned, 2, 'client-a'), true)
    assert.equal(canClaimAgencySlug('agency', owned, 2, 'client-c'), false)
    assert.equal(canClaimAgencySlug('agency', owned, 3, 'client-c'), true)
    assert.equal(canClaimAgencySlug('admin', owned, 2, 'client-c'), true)
    assert.equal(canClaimAgencySlug('pro', owned, 10, 'client-c'), false)
  })
})
