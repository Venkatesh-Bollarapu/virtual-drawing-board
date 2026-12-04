// Turns "which gesture + where is the fingertip" into drawing actions. Same behaviour as board_engine.py.
import { LM, dist } from './gestures.js'

// colour slots shown in the bar at the top of the stage (the last one is the eraser)
export const SLOTS = [
  { id: 'amber', label: 'Amber', color: '#ffb547' },
  { id: 'sky', label: 'Sky', color: '#4da3ff' },
  { id: 'rose', label: 'Rose', color: '#ff7ab0' },
  { id: 'mint', label: 'Mint', color: '#5be38a' },
  { id: 'eraser', label: 'Eraser', color: null },
]

export const BRUSH_MIN = 2
export const BRUSH_MAX = 25

const lerp = (v, a, b, c, d) => c + ((Math.min(Math.max(v, a), b) - a) / (b - a)) * (d - c)

export class GestureController {
  constructor(engine, { width = 640, height = 480, barHeight = 64 } = {}) {
    this.engine = engine
    this.width = width
    this.height = height
    this.barHeight = barHeight
    this.slot = 0
    this.brush = 6
    this.eraseRadius = 30
  }

  get isEraser() {
    return SLOTS[this.slot].color === null
  }

  /**
   * @param gesture stable gesture name
   * @param pts     21 [x, y] landmarks in stage pixels (or null when no hand is visible)
   * @returns a description of what was done, so the UI can paint it incrementally:
   *   { kind: 'segment' | 'dot' | 'erase' | 'slot' | 'brush' | 'idle', ... }
   */
  update(gesture, pts) {
    if (!pts) {
      this.engine.release()
      return { kind: 'idle' }
    }
    const tip = pts[LM.INDEX_TIP]
    const inBar = tip[1] < this.barHeight

    if (gesture === 'select') {
      this.engine.release()
      if (inBar) {
        const slot = Math.min(Math.floor((tip[0] / this.width) * SLOTS.length), SLOTS.length - 1)
        if (slot !== this.slot) {
          this.slot = Math.max(0, slot)
          return { kind: 'slot', slot: this.slot }
        }
      }
      return { kind: 'idle' }
    }

    if (gesture === 'resize') {
      this.engine.release()
      const d = dist(pts[LM.THUMB_TIP], pts[LM.LITTLE_TIP])
      const brush = Math.round(lerp(d, 40, 200, BRUSH_MIN, BRUSH_MAX))
      if (brush !== this.brush) {
        this.brush = brush
        return { kind: 'brush', brush }
      }
      return { kind: 'idle' }
    }

    if (gesture === 'draw' && !inBar) {
      if (this.isEraser) {
        const r = this.brush * 1.5
        this.engine.erase(tip[0], tip[1], r)
        return { kind: 'erase', at: tip, radius: r }
      }
      const color = SLOTS[this.slot].color
      const seg = this.engine.stroke(tip[0], tip[1], color, this.brush)
      return seg ? { kind: 'segment', seg, color, size: this.brush } : { kind: 'dot', at: tip, color, size: this.brush }
    }

    if (gesture === 'erase') {
      this.engine.erase(tip[0], tip[1], this.eraseRadius)
      return { kind: 'erase', at: tip, radius: this.eraseRadius }
    }

    this.engine.release() // pause / none / finger inside the colour bar
    return { kind: 'idle' }
  }
}
