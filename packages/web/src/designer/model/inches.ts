// Inches for the designer screen: how a length is written (frac, inT) and how one is read back
// (parseIn, parseNum). Ported from the approved mockup (docs/superpowers/mockups/2026-12-14-designer,
// Main.dc.html lines 789-829; digest §2.1 and §6). Inches only, to 1/32″, with the glyphs the
// screen uses: ″ (U+2033) and the minus sign − (U+2212).

const MINUS = '−'
const INCH = '″'

// A length to the nearest 1/32″ (halves round up).
export function r32(x: number): number {
  return Math.round(x * 32) / 32
}

// Whether a length is exactly on the 1/32″ grid the screen writes lengths to (float dust aside), so
// what is written is the length and not just near it. A third of an inch is not.
export function onGrid32(x: number): boolean {
  return Number.isFinite(x) && Math.abs(x * 32 - Math.round(x * 32)) < 1e-6
}

// A length up to the next 1/16″, forgiving the float dust a sum leaves (a panel's movement).
export function up16(x: number): number {
  return Math.ceil(x * 16 - 1e-9) / 16
}

// A length as a whole number and a reduced fraction of 32nds, for writing it and for drawing it
// as a stacked fraction. `whole` carries the minus sign and is '' for a bare fraction (1/2);
// `num` is 0 (and `den` 1) when there is no fraction. `s` is the one-line form: "18 11/32".
export function frac(x: number): { whole: string; num: number; den: number; s: string } {
  if (!Number.isFinite(x)) return { whole: '?', num: 0, den: 1, s: '?' }
  const t = Math.round(Math.abs(x) * 32)
  const neg = x < 0 && t > 0 // a length that rounds to nothing is 0, never "−0"
  const w = Math.floor(t / 32)
  let num = t % 32
  let den = 32
  while (num && num % 2 === 0) {
    num /= 2
    den /= 2
  }
  let whole = w === 0 && num ? '' : String(w)
  if (neg) whole = MINUS + whole
  const s = whole + (num ? (whole && whole !== MINUS ? ' ' : '') + num + '/' + den : '')
  return { whole, num, den: num ? den : 1, s }
}

// The one-line form with the inch glyph, for prose (notes, refusals, facts): "1 3/4″".
export function inT(x: number): string {
  return frac(x).s + INCH
}

// Reads a length typed in inches; NaN when it is refused. Accepts 5, 5.5, .5, 1/2, 5 1/2, 5-1/2,
// and negatives, with one trailing unit (″ " ” in inch inches) and the minus sign U+2212. Refuses
// words, Unicode fractions (5½), a plus sign, a trailing dot (5.), exponents (1e2) and a fraction
// over zero (5/0), so nothing infinite or NaN reaches a model.
export function parseIn(s: string): number {
  const text = String(s ?? '')
    .trim()
    .replace(/−/g, '-')
    .replace(/(″|"|”|inches|inch|in)$/i, '')
    .trim()
  if (!text) return NaN
  let v = NaN
  let m = text.match(/^(-?\d+(?:\.\d+)?)(?:\s*[-\s]\s*(\d+)\s*\/\s*(\d+))?$/)
  if (m) {
    v = parseFloat(m[1])
    if (m[2]) {
      const q = parseInt(m[2], 10) / parseInt(m[3], 10)
      v = m[1].startsWith('-') ? v - q : v + q
    }
  } else if ((m = text.match(/^(-?)(\d+)\s*\/\s*(\d+)$/))) {
    const f = parseInt(m[2], 10) / parseInt(m[3], 10)
    v = m[1] ? -f : f
  } else if (/^-?\.\d+$/.test(text)) {
    v = parseFloat(text)
  }
  return Number.isFinite(v) ? v : NaN
}

// Reads a count typed as a plain number: -?digits with an optional decimal part, nothing else;
// NaN when refused. A decimal (1.5) passes through, for the rule check to refuse; a number too
// long to be finite (400 nines) is refused here, as parseIn refuses it.
export function parseNum(s: string): number {
  const text = String(s ?? '')
    .trim()
    .replace(/−/g, '-')
  const v = /^-?\d+(\.\d+)?$/.test(text) ? parseFloat(text) : NaN
  return Number.isFinite(v) ? v : NaN
}
