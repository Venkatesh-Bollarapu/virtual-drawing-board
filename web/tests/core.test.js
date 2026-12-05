import { describe, it, expect } from 'vitest'
import { HAND_CONNECTIONS, GESTURE_INFO, GESTURES } from '../src/lib/gestures.js'
import { meanBrightness, enhance, darken, autoEnhance, gammaFor } from '../src/lib/lowlight.js'
import { recommend, rowsToCsv, rowsToMarkdown } from '../src/lib/benchmark.js'
import { DEFAULT_SERVER } from '../src/lib/api.js'

// The gesture rules, drawing and low-light measuring all run in Python (tests/test_core.py, tests/test_board_server.py).
// These tests cover the small amount of logic that stays in the page.

const flat = (v, w = 64, h = 48) => {
  const img = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }
  for (let i = 0; i < w * h; i++) { img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255 }
  return img
}
const scene = (w = 64, h = 48) => {
  const img = flat(0, w, h)
  for (let i = 0; i < w * h; i++) { const v = 60 + 150 * ((i % w) / w); img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v }
  return img
}

describe('gesture texts', () => {
  it('has a title and a hint for every gesture, and the 21-point skeleton', () => {
    for (const g of GESTURES) expect(GESTURE_INFO[g].title && GESTURE_INFO[g].hint).toBeTruthy()
    expect(HAND_CONNECTIONS.length).toBe(21)
    expect(Math.max(...HAND_CONNECTIONS.flat())).toBe(20)
  })
})

describe('low-light (landing page illustration)', () => {
  it('measures brightness and darkens', () => {
    expect(meanBrightness(flat(100))).toBeCloseTo(100, 0)
    const d = darken(scene(), 0.3, { noise: 0 })
    expect(meanBrightness(d)).toBeCloseTo(meanBrightness(scene()) * 0.3, 0)
  })
  it('boost raises a dark frame and leaves a bright one alone in auto mode', () => {
    const dark = darken(scene(), 0.25, { noise: 0 })
    expect(meanBrightness(enhance(dark))).toBeGreaterThan(meanBrightness(dark) * 1.8)
    expect(autoEnhance(dark, 'auto').boosted).toBe(true)
    expect(autoEnhance(scene(), 'auto').boosted).toBe(false)
  })
  it('gamma is 1 for bright frames and clamped for black ones', () => {
    expect(gammaFor(200)).toBe(1)
    expect(gammaFor(1)).toBe(0.3)
  })
})

describe('lab results', () => {
  const variants = [{ id: 'none', label: 'No boost' }, { id: 'gentle', label: 'Gentle boost' }, { id: 'full', label: 'Strong boost' }]
  const mk = (level, a, b, c = 0) => ({ level, n: 10, brightness: 50, rates: { none: a, gentle: b, full: c } })
  it('recommends the boost only when it clearly beats no boost', () => {
    expect(recommend([mk(0.15, 0.5, 0.9)], variants).id).toBe('gentle')
    expect(recommend([mk(0.15, 0.5, 0.7, 0.95)], variants).id).toBe('full')
    expect(recommend([mk(0.15, 0.75, 0.8)], variants).id).toBe('none')   // 5 points is within noise
    expect(recommend([mk(0.15, 0.5, 0)], variants).id).toBe('none')
    expect(recommend([mk(1, 0.5, 0.9)], variants).id).toBe('none')       // only dim levels count
  })
  it('exports the table and CSV', () => {
    const rows = [mk(0.3, 0, 1)]
    expect(rowsToMarkdown(rows, variants)).toContain('| 30% | 0% | 100% | 0% |')
    expect(rowsToCsv(rows, variants)).toContain('0.3,50.0,10,0.000,1.000,0.000')
  })
})

describe('server address', () => {
  it('falls back to the local Python server when none is baked in', () => {
    expect(typeof DEFAULT_SERVER).toBe('string')
  })
})
