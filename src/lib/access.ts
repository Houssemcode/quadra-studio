/**
 * Pure access tier, pass code, quota, and entitlement helpers for Quadra's
 * "Design Free, Publish with Pass" architecture.
 */

export type AccessTier = 'free' | 'pro' | 'agency' | 'admin'
export type PassTier = 'pro' | 'agency'
export type WorkType = 'bio' | 'card'

export interface WorkRef {
  type: WorkType
  slug: string
}

export interface PublishedWorkItem {
  type: WorkType
  slug: string
  title: string
  url: string
  updatedAt: number
  ownerCodeId: string
  ownerLabel?: string
}

export interface AccessSession {
  authEnabled: boolean
  authenticated: boolean
  tier: AccessTier
  label?: string
  codeId?: string
  quota: number
  usedWorks: number
  ownedWorks: WorkRef[]
  expiresAt: number | null
  isExpired: boolean
}

export interface AccessCodeRecord {
  codeId: string
  code: string
  label: string
  tier: PassTier
  quota: number
  ownedWorks: WorkRef[]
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
  quota: 0,
  usedWorks: 0,
  ownedWorks: [],
  expiresAt: null,
  isExpired: false,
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

export function canWriteWithSession(session: AccessSession): boolean {
  if (session.tier === 'admin') return true
  return session.authenticated && (session.tier === 'pro' || session.tier === 'agency') && !session.isExpired
}

export function hasProFeatures(session: AccessSession): boolean {
  return canWriteWithSession(session)
}

export function canPublishNewWork(session: AccessSession): boolean {
  if (session.tier === 'admin') return true
  if (!canWriteWithSession(session)) return false
  return session.usedWorks < session.quota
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
