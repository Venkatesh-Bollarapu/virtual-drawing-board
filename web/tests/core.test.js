import { describe, it, expect } from 'vitest'
import { ruleClassify, GestureStabilizer, HAND_CONNECTIONS } from '../src/lib/gestures.js'
import { DrawingEngine, renderOps } from '../src/lib/drawingEngine.js'
import { GestureController, SLOTS } from '../src/lib/controller.js'
import { meanBrightness, enhance, darken, autoEnhance, gammaFor } from '../src/lib/lowlight.js'
import { runBenchmark, rowsToMarkdown, recommend } from '../src/lib/benchmark.js'

// Build a synthetic hand: wrist at the bottom, fingers pointing up (up) or folded back towards the palm (down).
function hand({ index = false, middle = false, ring = false, little = false, pinch = false, spread = 80, tip = [320, 200] } = {}) {
  const pts = Array.from({ length: 21 }, () => [320, 400])
  pts[0] = [320, 400]            // wrist
  pts[9] = [320, 300]            // middle MCP  -> hand size 100
  const finger = (tipI, pipI, x, up) => {
    pts[pipI] = [x, 300]
    pts[tipI] = up ? [x, 200] : [x, 340]
  }
  finger(8, 6, 300, index)
  finger(12, 10, 320, middle)
  finger(16, 14, 340, ring)
  finger(20, 18, 360, little)
  pts[4] = [320 - spread, 330]   // thumb tip
  if (index) pts[8] = [...tip]
  if (pinch) pts[4] = [pts[8][0] + 10, pts[8][1] + 10]
  return pts
}

describe('gesture rules', () => {
  it('classifies each gesture', () => {
    expect(ruleClassify(hand({ index: true }))).toBe('draw')
    expect(ruleClassify(hand({ index: true, middle: true }))).toBe('pause')
    expect(ruleClassify(hand({ index: true, middle: true, ring: true }))).toBe('erase')
    expect(ruleClassify(hand({ index: true, middle: true, ring: true, little: true }))).toBe('resize')
    expect(ruleClassify(hand({ index: true, pinch: true }))).toBe('select')
    expect(ruleClassify(hand({}))).toBe('none')
  })
  it('is independent of hand scale and rotation of position', () => {
    const base = hand({ index: true })
    const shifted = base.map(([x, y]) => [x * 0.5 + 40, y * 0.5 + 10])
    expect(ruleClassify(shifted)).toBe('draw')
  })
  it('has the 21-point skeleton connections', () => {
    expect(HAND_CONNECTIONS.length).toBe(21)
  })
  it('stabilizer needs consecutive frames to switch', () => {
    const s = new GestureStabilizer(2)
    expect(s.update('draw')).toBe('none')
    expect(s.update('draw')).toBe('draw')
    expect(s.update('pause')).toBe('draw')   // one frame is not enough
    expect(s.update('draw')).toBe('draw')    // flicker ignored
    expect(s.update('pause')).toBe('draw')
    expect(s.update('pause')).toBe('pause')
    expect(s.update(null)).toBe('pause')
    expect(s.update(null)).toBe('none')
  })
})

describe('drawing engine', () => {
  it('draws, smooths and undoes', () => {
    const e = new DrawingEngine({ smoothing: 0.5 })
    expect(e.stroke(0, 0, '#fff', 4)).toBeNull()
    const seg = e.stroke(100, 0, '#fff', 4)
    expect(seg[1][0]).toBeCloseTo(50)          // moves halfway (exponential smoothing)
    e.release()
    e.stroke(10, 10, '#f00', 4)
    expect(e.ops.length).toBe(2)
    e.undo()
    expect(e.ops.length).toBe(1)
    e.clear()
    expect(e.hasInk).toBe(false)
  })
  it('groups an erase sweep into one undo step', () => {
    const e = new DrawingEngine()
    e.stroke(0, 0, '#fff', 4); e.stroke(50, 50, '#fff', 4); e.release()
    e.erase(10, 10, 30); e.erase(20, 20, 30); e.erase(30, 30, 30); e.release()
    expect(e.ops.length).toBe(2)
    expect(e.ops[1].points.length).toBe(3)
    e.undo()
    expect(e.ops.length).toBe(1)
  })
  it('replays operations onto a canvas context', () => {
    const calls = []
    const ctx = new Proxy({}, { get: (_, k) => (k === 'save' || k === 'restore' ? () => {} : (...a) => calls.push([k, ...a])), set: () => true })
    const e = new DrawingEngine()
    e.stroke(0, 0, '#fff', 4); e.stroke(10, 10, '#fff', 4); e.release(); e.erase(5, 5, 9); e.release()
    renderOps(ctx, e.ops, 640, 480)
    expect(calls.some((c) => c[0] === 'clearRect')).toBe(true)
    expect(calls.filter((c) => c[0] === 'lineTo').length).toBe(1)
    expect(calls.filter((c) => c[0] === 'arc').length).toBe(1)
  })
})

describe('controller', () => {
  const make = () => {
    const engine = new DrawingEngine({ smoothing: 1 })
    return { engine, c: new GestureController(engine, { width: 640, height: 480, barHeight: 64 }) }
  }
  it('draws with the index finger and pauses with two fingers', () => {
    const { engine, c } = make()
    c.update('draw', hand({ index: true, tip: [100, 200] }))
    const r = c.update('draw', hand({ index: true, tip: [150, 220] }))
    expect(r.kind).toBe('segment')
    expect(engine.ops[0].points.length).toBe(2)
    c.update('pause', hand({ index: true, middle: true }))
    expect(engine.active).toBeNull()
    c.update('draw', hand({ index: true, tip: [300, 300] }))
    expect(engine.ops.length).toBe(2)          // new stroke after the pause
  })
  it('does not draw inside the colour bar; pinching there picks a colour', () => {
    const { engine, c } = make()
    expect(c.update('draw', hand({ index: true, tip: [100, 30] })).kind).toBe('idle')
    expect(engine.ops.length).toBe(0)
    const r = c.update('select', hand({ index: true, pinch: true, tip: [400, 30] }))   // 400/640*5 = 3.1 -> slot 3
    expect(r).toEqual({ kind: 'slot', slot: 3 })
    expect(c.slot).toBe(3)
    c.update('select', hand({ index: true, pinch: true, tip: [630, 30] }))
    expect(SLOTS[c.slot].id).toBe('eraser')
  })
  it('open hand sets brush size within limits', () => {
    const { c } = make()
    const p = hand({ index: true, middle: true, ring: true, little: true })
    p[4] = [250, 330]; p[20] = [250, 330]   // thumb-little distance 0 -> minimum
    c.update('resize', p)
    expect(c.brush).toBe(2)
    p[4] = [100, 330]; p[20] = [420, 330]   // very wide -> maximum
    c.update('resize', p)
    expect(c.brush).toBe(25)
  })
  it('erase gesture erases and a lost hand lifts the pen', () => {
    const { engine, c } = make()
    c.update('draw', hand({ index: true, tip: [100, 200] }))
    expect(c.update('erase', hand({ index: true, middle: true, ring: true, tip: [100, 200] })).kind).toBe('erase')
    c.update('none', null)
    expect(engine.active).toBeNull()
  })
})

const flat = (v, w = 40, h = 30) => ({ data: new Uint8ClampedArray(w * h * 4).fill(v), width: w, height: h })
const scene = (w = 40, h = 30) => {
  const img = flat(0, w, h)
  for (let i = 0; i < w * h; i++) { const v = 60 + 150 * ((i % w) / w); img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255 }
  return img
}

describe('low-light', () => {
  it('measures brightness and darkens', () => {
    expect(meanBrightness(flat(100))).toBeCloseTo(100, 0)
    const d = darken(scene(), 0.3, { noise: 0 })
    expect(meanBrightness(d)).toBeCloseTo(meanBrightness(scene()) * 0.3, 0)
  })
  it('darken is reproducible', () => {
    const a = darken(scene(), 0.2, { seed: 7 }), b = darken(scene(), 0.2, { seed: 7 })
    expect(Array.from(a.data)).toEqual(Array.from(b.data))
  })
  it('boost raises a dark frame towards the target and leaves a bright one alone in auto mode', () => {
    const dark = darken(scene(), 0.25, { noise: 0 })
    const out = enhance(dark)
    expect(meanBrightness(out)).toBeGreaterThan(meanBrightness(dark) * 1.8)
    expect(autoEnhance(dark, 'auto').boosted).toBe(true)
    expect(autoEnhance(scene(), 'auto').boosted).toBe(false)
    expect(autoEnhance(scene(), 'on').boosted).toBe(true)
    expect(autoEnhance(dark, 'off').boosted).toBe(false)
  })
  it('gamma is 1 for bright frames and clamped for black ones', () => {
    expect(gammaFor(200)).toBe(1)
    expect(gammaFor(1)).toBe(0.3)
  })
})

describe('benchmark', () => {
  it('counts hands only on frames where one was visible at full brightness', async () => {
    const frames = [scene(), scene(), flat(0)]
    const detect = async (img) => meanBrightness(img) > 50
    const { rows, variants, framesUsable } = await runBenchmark(frames, detect, { levels: [1, 0.3, 0.08] })
    expect(framesUsable).toBe(2)
    expect(rows[0].rates.none).toBe(1)
    expect(rows[1].rates.none).toBe(0)       // too dark without boost
    expect(rows[1].rates.full).toBe(1)       // boost rescues it
    expect(rowsToMarkdown(rows, variants)).toContain('| 30% | 0% |')
  })
  it('recommends a boost only when it clearly beats no boost', () => {
    const variants = [{ id: 'none', label: 'No boost' }, { id: 'gentle', label: 'Gentle' }, { id: 'full', label: 'Strong' }]
    const mk = (a, b, c) => ({ level: 0.15, rates: { none: a, gentle: b, full: c } })
    expect(recommend([mk(0.5, 0.9, 0.2)], variants).id).toBe('gentle')
    expect(recommend([mk(0.75, 0.8, 0.0)], variants).id).toBe('none')   // 5 points is within noise
    expect(recommend([mk(0.5, 0, 0)], variants).id).toBe('none')
  })
  it('gentle boost does not stretch contrast', () => {
    const dark = darken(scene(), 0.25, { noise: 0 })
    const g = enhance(dark, { method: 'gentle' }), f = enhance(dark, { method: 'full' })
    const range = (im) => { let lo = 255, hi = 0; for (let i = 0; i < im.data.length; i += 4) { lo = Math.min(lo, im.data[i]); hi = Math.max(hi, im.data[i]) } return hi - lo }
    expect(range(f)).toBeGreaterThan(range(g))
  })
})
