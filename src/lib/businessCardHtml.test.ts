import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { SAMPLE_BUSINESS_CARD } from './businessCard.ts'
import { buildCardStandaloneHtml, buildCardVcardString } from './businessCardHtml.ts'

describe('businessCardHtml', () => {
  it('builds a valid vCard string for /c/<slug>/vcard', () => {
    const vcf = buildCardVcardString(SAMPLE_BUSINESS_CARD, 'https://quadra.dev/c/houssem')
    assert.ok(vcf.startsWith('BEGIN:VCARD'))
    assert.ok(vcf.includes('FN:Houssem Eddine Saifi'))
    assert.ok(vcf.includes('ORG:Quadra Studio'))
    assert.ok(vcf.includes('EMAIL;TYPE=INTERNET:hello@quadra.studio'))
  })

  it('renders an interactive mobile-first /c/<slug> HTML page with Front/Back toggle and direct actions', () => {
    const html = buildCardStandaloneHtml(SAMPLE_BUSINESS_CARD, 'houssem')
    assert.ok(html.startsWith('<!doctype html>'))
    assert.ok(html.includes('href="/c/houssem/vcard"'))
    assert.ok(html.includes('href="tel:+213555012345"'))
    assert.ok(html.includes('href="https://wa.me/213555012345"'))
    assert.ok(html.includes('href="mailto:hello@quadra.studio"'))
    assert.ok(html.includes('showSide(\'back\')'))
  })
})
