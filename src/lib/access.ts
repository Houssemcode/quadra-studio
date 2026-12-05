/**
 * Pure access tier, pass code, and entitlement helpers for Quadra's hybrid freemium model:
 * - Free: QR Studio + Link-in-Bio (up to 3 active links, "Powered by Quadra" badge)
 * - Pro Pass: Unlimited links, hide branding, full Business Card exports
 * - Agency Pass: Everything in Pro + manage up to N hosted /u/<slug> client pages
 * - Admin: Full access + Pass Code Manager
 */

export type AccessTier = 'free' | 'pro' | 'agency' | 'admin'
export type PassTier = 'pro' | 'agency'

export interface AccessSession {
  authEnabled: boolean
  authenticated: boolean
  tier: AccessTier
  label?: string
  maxPages: number
  ownedSlugs: string[]
  expiresAt: number | null
}

export interface AccessCodeRecord {
  code: string
  label: string
  tier: PassTier
  maxPages: number
  ownedSlugs: string[]
  active: boolean
  createdAt: number
  expiresAt: number | null
  lastUsedAt?: number
  useCount: number
}

export const FREE_MAX_BIO_LINKS = 3

export const DEFAULT_ACCESS_SESSION: AccessSession = {
  authEnabled: false,
  authenticated: false,
  tier: 'free',
  maxPages: 1,
  ownedSlugs: [],
  expiresAt: null,
}

export function normalizeAccessCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '')
}

export function isCodeExpired(record: Pick<AccessCodeRecord, 'expiresAt'>, now = Date.now()): boolean {
  if (record.expiresAt === null || record.expiresAt === undefined) return false
  return now >= record.expiresAt
}

export function isPassUsable(record: Pick<AccessCodeRecord, 'active' | 'expiresAt'>, now = Date.now()): boolean {
  return record.active && !isCodeExpired(record, now)
}

export function hasProFeatures(tier: AccessTier): boolean {
  return tier === 'pro' || tier === 'agency' || tier === 'admin'
}

export function hasAgencyFeatures(tier: AccessTier): boolean {
  return tier === 'agency' || tier === 'admin'
}

export function canClaimAgencySlug(
  tier: AccessTier,
  ownedSlugs: string[],
  maxPages: number,
  targetSlug: string,
): boolean {
  if (tier === 'admin') return true
  if (tier !== 'agency') return false
  if (ownedSlugs.includes(targetSlug)) return true
  return ownedSlugs.length < maxPages
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function formatPassCodeFromBytes(bytes: Uint8Array): string {
  const chars: string[] = []
  for (let i = 0; i < 8; i++) {
    const byte = bytes[i % bytes.length] ?? i
    chars.push(CODE_ALPHABET[byte % CODE_ALPHABET.length])
  }
  return `QDR-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}`
}
