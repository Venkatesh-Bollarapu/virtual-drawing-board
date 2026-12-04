// Drawing state, kept separate from the canvas so it can be unit-tested and undone.
// The drawing is a list of operations: ink strokes and erase sweeps. Undo removes the last one;
// the canvas is simply a picture of that list.

export class DrawingEngine {
  /** smoothing: 0..1 weight of the newest point (1 = no smoothing, 0.5 = default, lower = smoother) */
  constructor({ smoothing = 0.5 } = {}) {
    this.ops = []
    this.active = null // the stroke or erase sweep being drawn right now
    this.smoothing = smoothing
    this.prev = null
  }

  get hasInk() {
    return this.ops.length > 0
  }

  /** Start / continue an ink stroke. Returns the new segment [from, to] to paint, or null for the first point. */
  stroke(x, y, color, size) {
    if (!this.active || this.active.type !== 'stroke') {
      this.release()
      this.active = { type: 'stroke', color, size, points: [[x, y]] }
      this.ops.push(this.active)
      this.prev = [x, y]
      return null
    }
    const a = this.smoothing
    const sx = this.prev[0] + (x - this.prev[0]) * a
    const sy = this.prev[1] + (y - this.prev[1]) * a
    const seg = [this.prev, [sx, sy]]
    this.active.points.push([sx, sy])
    this.prev = [sx, sy]
    return seg
  }

  /** Erase a circle at (x, y). Consecutive calls form one sweep, so one undo removes the whole sweep. */
  erase(x, y, radius) {
    if (!this.active || this.active.type !== 'erase') {
      this.release()
      this.active = { type: 'erase', radius, points: [] }
      this.ops.push(this.active)
    }
    this.active.points.push([x, y])
    this.prev = null
  }

  /** Lift the pen: ends the current stroke or sweep. */
  release() {
    this.active = null
    this.prev = null
  }

  undo() {
    this.release()
    return this.ops.pop() ?? null
  }

  clear() {
    this.release()
    this.ops.length = 0
  }
}

// ---- painting ---------------------------------------------------------------------------------------------

export function paintSegment(ctx, color, size, a, b) {
  ctx.save()
  ctx.globalCompositeOperation = 'source-over'
  ctx.strokeStyle = color
  ctx.lineWidth = size
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(a[0], a[1])
  ctx.lineTo(b[0], b[1])
  ctx.stroke()
  ctx.restore()
}

export function paintDot(ctx, color, size, p) {
  ctx.save()
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(p[0], p[1], size / 2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

export function paintErase(ctx, p, radius) {
  ctx.save()
  ctx.globalCompositeOperation = 'destination-out'
  ctx.beginPath()
  ctx.arc(p[0], p[1], radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** Redraws everything from the operation list (used after undo / clear). */
export function renderOps(ctx, ops, width, height) {
  ctx.clearRect(0, 0, width, height)
  for (const op of ops) {
    if (op.type === 'erase') {
      for (const p of op.points) paintErase(ctx, p, op.radius)
    } else if (op.points.length === 1) {
      paintDot(ctx, op.color, op.size, op.points[0])
    } else {
      for (let i = 1; i < op.points.length; i++) paintSegment(ctx, op.color, op.size, op.points[i - 1], op.points[i])
    }
  }
}
