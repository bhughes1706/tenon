import { describe, it, expect } from 'vitest'
import { frac, inT, parseIn, parseNum, r32, up16 } from '../model/inches.js'

// The inch formatting and parsing the screen shares, ported from the approved mockup
// (docs/superpowers/mockups/2026-12-14-designer, digest §2.1 and §6, run.cjs #42-43).

describe('frac', () => {
  it('rounds to the nearest 1/32 and reduces the fraction', () => {
    expect(frac(1.75).s).toBe('1 3/4')
    expect(frac(0.375).s).toBe('3/8')
    expect(frac(18 + 1 / 3).s).toBe('18 11/32') // run.cjs #43
    expect(frac(5.96875).s).toBe('5 31/32')
    expect(frac(0.5).s).toBe('1/2')
    expect(frac(1.0625).s).toBe('1 1/16')
  })

  it('rounds half up at the 1/64 boundary', () => {
    expect(frac(1 / 64).s).toBe('1/32')
    expect(frac(3 / 64).s).toBe('1/16')
  })

  it('shows a whole number when the fraction rounds away', () => {
    expect(frac(2.999).s).toBe('3')
    expect(frac(0.0001).s).toBe('0')
    expect(frac(42).s).toBe('42')
    expect(frac(0).s).toBe('0')
  })

  it('writes a negative with the minus sign U+2212', () => {
    expect(frac(-0.5).s).toBe('−1/2')
    expect(frac(-2).s).toBe('−2')
    expect(frac(-2.25).s).toBe('−2 1/4')
  })

  it('never writes a negative zero', () => {
    expect(frac(-0.001).s).toBe('0')
    expect(frac(-1e-12).s).toBe('0')
  })

  it('splits the parts the stacked fraction is drawn from', () => {
    expect(frac(18 + 1 / 3)).toEqual({ whole: '18', num: 11, den: 32, s: '18 11/32' })
    expect(frac(0.5)).toEqual({ whole: '', num: 1, den: 2, s: '1/2' })
    expect(frac(42)).toEqual({ whole: '42', num: 0, den: 1, s: '42' })
    expect(frac(0)).toEqual({ whole: '0', num: 0, den: 1, s: '0' })
    expect(frac(-0.5)).toEqual({ whole: '−', num: 1, den: 2, s: '−1/2' })
    expect(frac(-2.25)).toEqual({ whole: '−2', num: 1, den: 4, s: '−2 1/4' })
  })

  it('shows ? for a number that is not finite, never NaN', () => {
    for (const x of [NaN, Infinity, -Infinity]) {
      expect(frac(x).s).toBe('?')
      expect(inT(x)).toBe('?″')
    }
  })
})

describe('inT', () => {
  it('is frac plus the inch glyph U+2033', () => {
    expect(inT(1.75)).toBe('1 3/4″')
    expect(inT(1 / 16)).toBe('1/16″')
    expect(inT(42)).toBe('42″')
    expect(inT(-3)).toBe('−3″')
  })
})

describe('r32 and up16', () => {
  it('r32 rounds to the nearest 1/32', () => {
    expect(r32(18.34375)).toBe(18.34375)
    expect(r32(18 + 1 / 3)).toBe(18.34375)
    expect(r32(0.01)).toBe(0)
    expect(r32(0.02)).toBe(1 / 32)
  })

  it('up16 rounds up to the next 1/16, forgiving float dust', () => {
    expect(up16(0.2568)).toBe(5 / 16)
    expect(up16(0.0994)).toBe(1 / 8)
    expect(up16(0.3125)).toBe(5 / 16) // already on a sixteenth stays
    expect(up16(0.3125 + 1e-12)).toBe(5 / 16)
    expect(up16(0.3126)).toBe(6 / 16)
  })
})

describe('parseIn', () => {
  it('reads whole, decimal and mixed inches', () => {
    expect(parseIn('42')).toBe(42)
    expect(parseIn('5.5')).toBe(5.5)
    expect(parseIn('5 1/2')).toBe(5.5)
    expect(parseIn('5-1/2')).toBe(5.5)
    expect(parseIn('5 - 1/2')).toBe(5.5)
    expect(parseIn('5 1 / 2')).toBe(5.5)
    expect(parseIn('41 1/2')).toBe(41.5) // run.cjs #42
    expect(parseIn('41-1/2')).toBe(41.5)
  })

  it('reads bare fractions and leading-dot decimals', () => {
    expect(parseIn('1/2')).toBe(0.5)
    expect(parseIn('3/8')).toBe(0.375)
    expect(parseIn('.5')).toBe(0.5)
    expect(parseIn('-.5')).toBe(-0.5)
  })

  it('reads negatives, with the hyphen or the minus sign U+2212', () => {
    expect(parseIn('-3')).toBe(-3)
    expect(parseIn('−3')).toBe(-3)
    expect(parseIn('-1/2')).toBe(-0.5)
    expect(parseIn('-5 1/2')).toBe(-5.5)
    expect(parseIn('-0 1/2')).toBe(-0.5)
  })

  it('strips one trailing unit', () => {
    expect(parseIn('5 1/2"')).toBe(5.5)
    expect(parseIn('1.75"')).toBe(1.75) // run.cjs #42
    expect(parseIn('5 1/2″')).toBe(5.5)
    expect(parseIn('5 1/2”')).toBe(5.5)
    expect(parseIn('5 1/2 in')).toBe(5.5)
    expect(parseIn('3 3/8in')).toBe(3.375)
    expect(parseIn('1.75 inches')).toBe(1.75)
    expect(parseIn('2 INCH')).toBe(2)
    expect(parseIn('  42  ')).toBe(42)
  })

  it('refuses anything else with NaN', () => {
    for (const bad of ['', '   ', 'abc', '5½', '5 ½', '+5', '5.', '1e2', '5/', 'in', '5 1/', '5 in in', '5--1/2', '1,5']) {
      expect(parseIn(bad), JSON.stringify(bad)).toBeNaN()
    }
  })

  it('refuses a fraction over zero, so nothing infinite gets through', () => {
    for (const bad of ['5/0', '1 1/0', '0/0']) expect(parseIn(bad), bad).toBeNaN()
  })

  it('refuses what is not a string', () => {
    expect(parseIn(undefined as unknown as string)).toBeNaN()
    expect(parseIn(null as unknown as string)).toBeNaN()
  })
})

describe('parseNum', () => {
  it('reads a plain number, decimals included', () => {
    expect(parseNum('2')).toBe(2)
    expect(parseNum('0')).toBe(0)
    expect(parseNum('1.5')).toBe(1.5) // decimals pass to the rule check
    expect(parseNum('-1')).toBe(-1)
    expect(parseNum('−1')).toBe(-1)
    expect(parseNum('  3 ')).toBe(3)
  })

  it('refuses fractions, units and words', () => {
    for (const bad of ['1 1/2', '1/2', '', 'two', '2"', '+2', '2.', '.5', '1e2']) {
      expect(parseNum(bad), JSON.stringify(bad)).toBeNaN()
    }
  })
})

describe('a number too long to be finite', () => {
  // 400 digits is past the largest double: parseFloat gives Infinity, which no model may hold.
  const huge = '9'.repeat(400)

  it('parseNum refuses it, as it refuses other nonsense', () => {
    for (const bad of [huge, `-${huge}`, `${huge}.5`]) expect(parseNum(bad), bad.slice(0, 8)).toBeNaN()
  })

  it('parseIn refuses it too, whole, decimal or mixed', () => {
    for (const bad of [huge, `-${huge}`, `${huge}.5`, `${huge} 1/2`, `${huge}/${huge}`]) {
      expect(parseIn(bad), bad.slice(0, 8)).toBeNaN()
    }
  })
})
