# Quadra: QR codes, business cards & link-in-bio in the browser

Make QR codes for links, text, WiFi, contacts, email, phone, SMS, WhatsApp, map locations, calendar events, SEPA/PayPal/UPI payments, crypto wallets, social profiles, app store downloads, and video meetings.
Design double-sided **business cards** with embedded smart QR codes (600 DPI PNG, vector SVG, and ZIP print packs) and build **link-in-bio pages** with instant `#bio=` shareable URLs, `.vcf` contact cards, QR codes, and standalone `index.html` exports.

Everything runs in the visitor's browser. There is no backend and no database, so it can be hosted for free as static files
and it never sleeps. The codes are static: they hold the content directly, so they never expire.

## Run it on your computer

You need Node.js 20 or newer.

```bash
npm install
npm run dev      # opens http://localhost:5173
npm test         # unit tests for the QR content and the scan checks
npm run build    # type-checks, then writes the site to dist/
```

## Deploy to Cloudflare Workers (free)

This repository includes `wrangler.jsonc` configured for **Cloudflare Workers Static Assets** (`./dist` with SPA fallback and `public/_headers`).

Option A, from GitHub (updates on every push):

1. Push this folder to a GitHub repository.
2. In the Cloudflare dashboard open **Workers & Pages**, create a **Worker** connected to your repository.
3. Build command: `npm run build`. Deploy command: `npx wrangler deploy`. Node version is pinned to 22 by `.node-version`.
4. Save and deploy. You get a `*.workers.dev` address, and you can attach a custom domain in **Settings → Domains & Routes**.

Option B, direct upload from your computer:

```bash
npx wrangler login   # first time only
npm run deploy       # runs type-check, Vite build, and wrangler deploy
```

`public/_headers` adds basic security headers and long caching for the built files.

### Optional: Host `/u/<slug>` Link-in-Bio pages on Cloudflare Workers KV

The Worker entry point (`worker/index.ts`) can also host users' Link-in-Bio pages at short `/u/<slug>` URLs using Cloudflare Workers KV:

```bash
npx wrangler kv namespace create BIO_KV
```

Copy the returned `id`, uncomment the `kv_namespaces` block in `wrangler.jsonc`, and run `npm run deploy`. Users can then publish, update, and unpublish `/u/their-name` directly from the **Link in Bio → Share, HTML & QR** tab.

## Where things are

| Path | What it does |
| --- | --- |
| `src/lib/payload.ts` | Builds the exact text for each QR type (WiFi, vCard, event and so on) |
| `src/lib/style.ts` | Style settings, presets, and the options passed to the QR library |
| `src/lib/scanSafety.ts` | Contrast, logo size and border checks that warn before a code fails to scan |
| `src/hooks/useQrCode.ts` | Draws the preview and exports PNG and SVG with `qr-code-styling` |
| `src/components/` | The form, the style panel and the preview sheet |

To rename the product, change "Quadra" in `index.html` and in the header in `src/App.tsx`.

To add a QR type: add its data shape, default and builder in `payload.ts` (and a test), then add its form fields in
`ContentForm.tsx`.

## Before you print a code

- Scan it with at least two phones (iPhone camera and an Android phone) from the distance people will use.
- Dark code on a light background is the safest. The app warns when contrast is low, the logo is large or the border is small.
- Arabic and other non-Latin text: test a sample code on a real phone before relying on it.
- Keep the SVG for print. It stays sharp at any size.

## Author

Created and maintained by **Houssem Eddine Saifi** ([@Houssemcode](https://github.com/Houssemcode)).

