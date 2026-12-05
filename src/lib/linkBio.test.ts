import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_LINK_BIO,
  SAMPLE_LINK_BIO,
  buildBioShareUrl,
  buildBioStandaloneHtml,
  buildBioVcardString,
  decodeBioFromHash,
  encodeBioToHash,
  getBioInitials,
  hasBioContent,
  resolveSocialUrl,
  sanitizeSafeUrl,
} from './linkBio.ts'

describe('linkBio URL safety and helpers', () => {
  it('sanitizes safe URLs and blocks javascript/data schemes', () => {
    assert.equal(sanitizeSafeUrl('example.com/shop'), 'https://example.com/shop')
    assert.equal(sanitizeSafeUrl('https://quadra.dev'), 'https://quadra.dev')
    assert.equal(sanitizeSafeUrl('mailto:hi@quadra.dev'), 'mailto:hi@quadra.dev')
    assert.equal(sanitizeSafeUrl('javascript:alert(1)'), '')
    assert.equal(sanitizeSafeUrl('data:text/html,<script>'), '')
  })

  it('resolves social usernames and full URLs cleanly', () => {
    assert.equal(resolveSocialUrl('github', '@Houssemcode'), 'https://github.com/Houssemcode')
    assert.equal(resolveSocialUrl('x', 'quadra'), 'https://x.com/quadra')
    assert.equal(resolveSocialUrl('email', 'hi@quadra.dev'), 'mailto:hi@quadra.dev')
    assert.equal(resolveSocialUrl('whatsapp', '+213 555 01 23 45'), 'https://wa.me/213555012345')
    assert.equal(resolveSocialUrl('instagram', 'https://instagram.com/custom'), 'https://instagram.com/custom')
  })

  it('computes initials and detects non-empty profiles', () => {
    assert.equal(getBioInitials('Houssem Eddine Saifi'), 'HS')
    assert.equal(getBioInitials(''), 'Q')
    assert.equal(hasBioContent(DEFAULT_LINK_BIO), false)
    assert.equal(hasBioContent(SAMPLE_LINK_BIO), true)
  })
})

describe('linkBio hash codec', () => {
  it('round-trips a full Link-in-Bio profile through #bio= hash URL', () => {
    const hash = encodeBioToHash(SAMPLE_LINK_BIO)
    assert.ok(hash.startsWith('#bio='))

    const decoded = decodeBioFromHash(hash)
    assert.ok(decoded)
    assert.equal(decoded.displayName, SAMPLE_LINK_BIO.displayName)
    assert.equal(decoded.handle, SAMPLE_LINK_BIO.handle)
    assert.equal(decoded.headline, SAMPLE_LINK_BIO.headline)
    assert.equal(decoded.bio, SAMPLE_LINK_BIO.bio)
    assert.equal(decoded.links.length, SAMPLE_LINK_BIO.links.length)
    assert.equal(decoded.links[0].title, SAMPLE_LINK_BIO.links[0].title)
    assert.equal(decoded.links[0].featured, true)
    assert.equal(decoded.socials.github, 'Houssemcode')
    assert.equal(decoded.showSaveContact, true)
  })

  it('strips large uploaded raster photos from compact hash URLs', () => {
    const withUpload = {
      ...SAMPLE_LINK_BIO,
      avatarMode: 'upload' as const,
      avatarUpload: 'data:image/png;base64,' + 'A'.repeat(4000),
    }
    const shareUrl = buildBioShareUrl(withUpload, 'https://quadra.pages.dev/')
    assert.ok(shareUrl.length < 1500)
    const decoded = decodeBioFromHash(new URL(shareUrl).hash)
    assert.ok(decoded)
    assert.equal(decoded.avatarMode, 'initials')
    assert.equal(decoded.avatarUpload, null)
  })

  it('returns null for invalid or unrelated hashes', () => {
    assert.equal(decodeBioFromHash(''), null)
    assert.equal(decodeBioFromHash('#preview-sheet'), null)
    assert.equal(decodeBioFromHash('#bio=not-valid-base64!!!'), null)
  })
})

describe('linkBio vCard and standalone HTML export', () => {
  it('builds a vCard payload for Save Contact', () => {
    const vcf = buildBioVcardString(SAMPLE_LINK_BIO)
    assert.ok(vcf.includes('BEGIN:VCARD'))
    assert.ok(vcf.includes('FN:Houssem Eddine Saifi'))
    assert.ok(vcf.includes('ORG:Quadra Studio'))
  })

  it('renders a self-contained HTML file with escaped user content', () => {
    const bio = {
      ...SAMPLE_LINK_BIO,
      displayName: 'Ada <Script>',
      links: [
        ...SAMPLE_LINK_BIO.links,
        {
          id: 'bad',
          title: 'Unsafe',
          url: 'javascript:alert(1)',
          subtitle: '',
          icon: 'link' as const,
          featured: false,
          enabled: true,
        },
      ],
    }
    const html = buildBioStandaloneHtml(bio)
    assert.ok(html.startsWith('<!doctype html>'))
    assert.ok(html.includes('Ada &lt;Script&gt;'))
    assert.ok(!html.includes('javascript:alert(1)'))
    assert.ok(html.includes('Save Contact (.vcf)'))
  })
})
