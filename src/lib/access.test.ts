import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_ACCESS_SESSION,
  FREE_MAX_BIO_LINKS,
  canPublishNewWork,
  canWriteWithSession,
  formatPassCodeFromBytes,
  hasProFeatures,
  isCodeExpired,
  isPassUsable,
  normalizeAccessCode,
} from './access.ts'
import type { AccessSession } from './access.ts'

describe('access tiers, quotas, and pass codes', () => {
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

  it('locks write/publish/export when expired or free, while allowing active passes within quota', () => {
    assert.equal(FREE_MAX_BIO_LINKS, 3)
    assert.equal(canWriteWithSession(DEFAULT_ACCESS_SESSION), false)
    assert.equal(hasProFeatures(DEFAULT_ACCESS_SESSION), false)

    const activePro: AccessSession = {
      authEnabled: true,
      authenticated: true,
      tier: 'pro',
      label: 'Karim',
      codeId: 'abc',
      quota: 2,
      usedWorks: 1,
      ownedWorks: [{ type: 'bio', slug: 'karim' }],
      expiresAt: Date.now() + 86_400_000,
      isExpired: false,
    }
    assert.equal(canWriteWithSession(activePro), true)
    assert.equal(hasProFeatures(activePro), true)
    assert.equal(canPublishNewWork(activePro), true)
    assert.equal(canPublishNewWork({ ...activePro, usedWorks: 2 }), false)

    const expiredPro: AccessSession = { ...activePro, isExpired: true }
    assert.equal(canWriteWithSession(expiredPro), false)
    assert.equal(hasProFeatures(expiredPro), false)
    assert.equal(canPublishNewWork(expiredPro), false)

    const adminSession: AccessSession = {
      ...DEFAULT_ACCESS_SESSION,
      authEnabled: true,
      authenticated: true,
      tier: 'admin',
      quota: 999,
    }
    assert.equal(canWriteWithSession(adminSession), true)
    assert.equal(canPublishNewWork(adminSession), true)
  })
})
