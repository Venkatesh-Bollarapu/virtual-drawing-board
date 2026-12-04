// Hand-gesture rules. A direct port of gestures.py from the desktop version, so both behave the same.
// MediaPipe gives 21 landmarks per hand; here they are plain [x, y] pixel pairs.

export const GESTURES = ['none', 'draw', 'pause', 'erase', 'resize', 'select']

export const LM = { WRIST: 0, THUMB_TIP: 4, INDEX_TIP: 8, MIDDLE_MCP: 9, LITTLE_TIP: 20 }

// [fingertip, PIP joint] for the four fingers
const FINGER_JOINTS = { index: [8, 6], middle: [12, 10], ring: [16, 14], little: [20, 18] }

// thumb-to-index distance below this fraction of the hand size counts as a pinch
export const PINCH_RATIO = 0.5

// the 21-point hand skeleton, used to draw the overlay
export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
]

export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** MediaPipe normalised landmarks -> [[x, y], ...] in pixels. */
export function landmarksToPoints(landmarks, width, height) {
  return landmarks.map((p) => [p.x * width, p.y * height])
}

/** Wrist -> middle-finger knuckle. Makes every rule independent of how close the hand is to the camera. */
export const handSize = (pts) => dist(pts[LM.MIDDLE_MCP], pts[LM.WRIST]) + 1e-6

/** A finger is "up" when its tip is farther from the wrist than its middle joint (works when the hand is tilted). */
export function fingerStates(pts) {
  const wrist = pts[LM.WRIST]
  const out = {}
  for (const [name, [tip, pip]] of Object.entries(FINGER_JOINTS)) {
    out[name] = dist(pts[tip], wrist) > dist(pts[pip], wrist)
  }
  return out
}

export const isPinch = (pts) => dist(pts[LM.THUMB_TIP], pts[LM.INDEX_TIP]) < PINCH_RATIO * handSize(pts)

export function ruleClassify(pts) {
  const f = fingerStates(pts)
  if (isPinch(pts)) return 'select'
  if (f.index && f.middle && f.ring && f.little) return 'resize'
  if (f.index && f.middle && f.ring) return 'erase'
  if (f.index && f.middle) return 'pause'
  if (f.index && !f.middle && !f.ring) return 'draw'
  return 'none'
}

/**
 * Stops the gesture from flickering: a new gesture only takes over after it has been seen
 * `need` frames in a row. A lost hand counts as "none".
 */
export class GestureStabilizer {
  constructor(need = 2) {
    this.need = need
    this.current = 'none'
    this.candidate = 'none'
    this.count = 0
  }
  update(raw) {
    const g = raw ?? 'none'
    if (g === this.current) {
      this.candidate = g
      this.count = 0
      return this.current
    }
    if (g === this.candidate) this.count += 1
    else {
      this.candidate = g
      this.count = 1
    }
    if (this.count >= this.need) {
      this.current = g
      this.count = 0
    }
    return this.current
  }
  reset() {
    this.current = this.candidate = 'none'
    this.count = 0
  }
}

export const GESTURE_INFO = {
  draw: { title: 'Draw', hint: 'Raise only your index finger' },
  pause: { title: 'Pause', hint: 'Raise index and middle finger' },
  erase: { title: 'Erase', hint: 'Raise three fingers and sweep' },
  resize: { title: 'Brush size', hint: 'Open hand: spread thumb and little finger' },
  select: { title: 'Pick colour', hint: 'Pinch thumb and index over the colour bar' },
  none: { title: 'Waiting', hint: 'Show your hand to the camera' },
}
