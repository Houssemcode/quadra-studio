import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  CARD_TEMPLATES,
  DEFAULT_BUSINESS_CARD,
  SAMPLE_BUSINESS_CARD,
  buildCardQrPayload,
  buildCardSvgString,
  cardDimensions,
  embedSvgFragment,
  getCardInitials,
  splitFullName,
} from './businessCard.ts'

describe('businessCard helpers', () => {
  it('returns standard 300-DPI dimensions for horizontal and vertical orientations', () => {
    assert.deepEqual(cardDimensions('horizontal'), { width: 1050, height: 600 })
    assert.deepEqual(cardDimensions('vertical'), { width: 600, height: 1050 })
  })

  it('extracts monogram initials cleanly', () => {
    assert.equal(getCardInitials('Houssem Eddine Saifi', ''), 'HS')
    assert.equal(getCardInitials('Nadia', ''), 'NA')
    assert.equal(getCardInitials('', 'Quadra Studio'), 'QS')
    assert.equal(getCardInitials('', ''), 'Q')
  })

  it('splits full names into first and last names', () => {
    assert.deepEqual(splitFullName('Nadia Bensalem'), { firstName: 'Nadia', lastName: 'Bensalem' })
    assert.deepEqual(splitFullName('Houssem Eddine Saifi'), { firstName: 'Houssem Eddine', lastName: 'Saifi' })
    assert.deepEqual(splitFullName('Cher'), { firstName: 'Cher', lastName: '' })
  })

  it('builds vCard, link-in-bio, and URL QR payloads from card fields', () => {
    const vcardRes = buildCardQrPayload(SAMPLE_BUSINESS_CARD)
    assert.equal(vcardRes.problem, null)
    assert.ok(vcardRes.value.startsWith('BEGIN:VCARD'))
    assert.ok(vcardRes.value.includes('FN:Houssem Eddine Saifi'))
    assert.ok(vcardRes.value.includes('ORG:Quadra Studio'))

    const bioRes = buildCardQrPayload({ ...SAMPLE_BUSINESS_CARD, qrMode: 'linkbio' }, 'https://quadra.pages.dev/#bio=abc')
    assert.equal(bioRes.problem, null)
    assert.equal(bioRes.value, 'https://quadra.pages.dev/#bio=abc')

    const missingBioRes = buildCardQrPayload({ ...SAMPLE_BUSINESS_CARD, qrMode: 'linkbio' }, '')
    assert.ok(missingBioRes.problem)

    const urlRes = buildCardQrPayload({ ...SAMPLE_BUSINESS_CARD, qrMode: 'url', customQrUrl: 'quadra.dev' })
    assert.equal(urlRes.problem, null)
    assert.equal(urlRes.value, 'https://quadra.dev')
  })

  it('embeds external QR SVG markup inside a positioned nested SVG', () => {
    const raw = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" fill="#fff"/></svg>'
    const embedded = embedSvgFragment(raw, 40, 50, 120)
    assert.ok(embedded.startsWith('<svg x="40" y="50" width="120" height="120" viewBox="0 0 200 200"'))
    assert.ok(embedded.includes('<rect width="200" height="200" fill="#fff"/>'))
    assert.ok(!embedded.includes('<?xml'))
  })

  it('renders valid front and back vector SVGs across all templates and orientations', () => {
    const fakeQr = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="10" y="10" width="80" height="80" fill="#111"/></svg>'

    for (const tpl of CARD_TEMPLATES) {
      for (const orientation of ['horizontal', 'vertical'] as const) {
        const card = {
          ...SAMPLE_BUSINESS_CARD,
          template: tpl.id,
          orientation,
          accentColor: tpl.accentColor,
          accentColor2: tpl.accentColor2,
          bgColor: tpl.bgColor,
          textColor: tpl.textColor,
        }
        const front = buildCardSvgString('front', card, fakeQr)
        const back = buildCardSvgString('back', card, fakeQr)
        const dims = cardDimensions(orientation)

        assert.ok(front.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'))
        assert.ok(front.includes(`viewBox="0 0 ${dims.width} ${dims.height}"`))
        assert.ok(front.includes('Houssem Eddine Saifi'))
        assert.ok(back.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'))
        assert.ok(back.includes('Scan to save contact'))
      }
    }

    // Escapes XML characters safely
    const xssCard = { ...DEFAULT_BUSINESS_CARD, fullName: 'Ada <Admin> & "Co"', company: 'A&B' }
    const svg = buildCardSvgString('front', xssCard, null)
    assert.ok(svg.includes('Ada &lt;Admin&gt; &amp; &quot;Co&quot;'))
  })
})
