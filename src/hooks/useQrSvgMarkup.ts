import { useEffect, useState } from 'react'
import QRCodeStyling from 'qr-code-styling'
import { DEFAULT_STYLE, toRenderOptions } from '../lib/style'
import type { StyleState } from '../lib/style'

type StylingOptions = NonNullable<ConstructorParameters<typeof QRCodeStyling>[0]>

/**
 * Generates raw SVG markup for a QR code so it can be embedded directly into
 * Business Card SVGs or rendered inline without losing vector sharpness.
 */
export function useQrSvgMarkup(
  value: string,
  accentColor: string,
  enabled: boolean,
  baseStyle?: Partial<StyleState>,
) {
  const [svgMarkup, setSvgMarkup] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled || !value) {
      setSvgMarkup(null)
      return
    }

    let cancelled = false
    const timer = window.setTimeout(async () => {
      try {
        const mergedStyle: StyleState = {
          ...DEFAULT_STYLE,
          dotShape: 'rounded',
          eyeFrameShape: 'extra-rounded',
          eyeDotShape: 'dot',
          marginPct: 4,
          errorCorrection: 'M',
          ...baseStyle,
          color: accentColor,
          background: '#ffffff',
          transparent: false,
          gradient: false,
          customEyeColors: false,
        }
        const options = toRenderOptions(mergedStyle, value, 256, 'svg') as unknown as StylingOptions
        const qr = new QRCodeStyling(options)
        const raw = await qr.getRawData('svg')
        if (cancelled || !raw) return
        const text = raw instanceof Blob ? await raw.text() : new TextDecoder().decode(new Uint8Array(raw))
        if (!cancelled) setSvgMarkup(text)
      } catch {
        if (!cancelled) setSvgMarkup(null)
      }
    }, 90)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [value, accentColor, enabled, baseStyle])

  return svgMarkup
}

/**
 * Rasterizes a self-contained SVG string into a crisp high-resolution PNG Blob.
 */
export async function svgStringToPngBlob(svgMarkup: string, width: number, height: number): Promise<Blob> {
  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(svgBlob)
  try {
    const img = new Image()
    img.decoding = 'async'
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('Failed to load SVG into image'))
      img.src = url
    })
    if (typeof img.decode === 'function') {
      await img.decode().catch(() => undefined)
    }

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D context unavailable')
    ctx.drawImage(img, 0, 0, width, height)

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))), 'image/png')
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}
