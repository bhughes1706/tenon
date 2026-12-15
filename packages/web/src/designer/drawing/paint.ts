// The colours the designer's drawings paint wood and hardware in (digest §7.3), shared by the
// whole door (doorScene), any model's boards (genericScene) and the joint close-up (jointScene).
// Pure: no React, no engine.

import { speciesColor } from '../../lib/speciesColors.js'
import type { RGB } from './projection.js'

export const PICK_RGB: RGB = [204, 192, 247]
export const METAL_RGB: RGB = [112, 118, 126]
export const LOOSE_RGB: RGB = [236, 226, 204]
const PANEL_TONE = 0.96 // a panel is this much of its wood's colour

// A CSS colour as speciesColor writes it (#rrggbb, #rgb or hsl()), as rgb.
function cssRgb(css: string): RGB {
  const s = css.trim()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s)
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1]
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB
  }
  const hsl = /^hsl\(\s*([\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%\s*\)$/i.exec(s)
  if (hsl) {
    const [H, S, L] = [Number(hsl[1]), Number(hsl[2]) / 100, Number(hsl[3]) / 100]
    const a = S * Math.min(L, 1 - L)
    const f = (n: number): number => {
      const k = (n + H / 30) % 12
      return Math.round(255 * (L - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
    }
    return [f(0), f(8), f(4)]
  }
  return [214, 193, 147] // never met: speciesColor writes one of the two
}

// A wood's colour (its frame parts; a panel is PANEL_TONE of it).
export function woodRgb(species: string): RGB {
  return cssRgb(speciesColor(species))
}

export const panelRgb = (species: string): RGB => woodRgb(species).map((c) => c * PANEL_TONE) as RGB
