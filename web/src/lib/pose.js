// Draws a stylised hand skeleton (21 points, same layout as MediaPipe) for illustrations.
// Pose is described by which fingers are raised; coordinates live in a 200 x 260 box.

const FAN = { index: [-0.12, -1], middle: [0, -1], ring: [0.1, -1], little: [0.22, -0.97] }
const MCP = { index: [72, 150], middle: [98, 142], ring: [124, 150], little: [148, 166] }
const LEN = [46, 32, 26]

export function handPose({ thumb = false, index = false, middle = false, ring = false, little = false, pinch = false } = {}) {
  const pts = new Array(21)
  pts[0] = [100, 242]
  // thumb: 1 CMC, 2 MCP, 3 IP, 4 tip
  pts[1] = [76, 218]
  pts[2] = [56, 192]
  if (pinch) {
    pts[3] = [52, 152]; pts[4] = [66, 112]
  } else if (thumb) {
    pts[3] = [38, 168]; pts[4] = [28, 142]
  } else {
    pts[3] = [66, 178]; pts[4] = [88, 184]
  }
  const order = ['index', 'middle', 'ring', 'little']
  const up = { index, middle, ring, little }
  order.forEach((name, k) => {
    const base = 5 + k * 4
    const [mx, my] = MCP[name]
    const [dx, dy] = FAN[name]
    pts[base] = [mx, my]
    const raised = up[name] || (pinch && name === 'index')
    if (pinch && name === 'index') {
      pts[base + 1] = [66, 114]; pts[base + 2] = [66, 96]; pts[base + 3] = [70, 80]
      return
    }
    if (raised) {
      const p = [mx + dx * LEN[0], my + dy * LEN[0]]
      const d = [p[0] + dx * LEN[1], p[1] + dy * LEN[1]]
      pts[base + 1] = p
      pts[base + 2] = d
      pts[base + 3] = [d[0] + dx * LEN[2], d[1] + dy * LEN[2]]
    } else {
      const p = [mx + dx * 10, my - 30]
      pts[base + 1] = p
      pts[base + 2] = [p[0], p[1] + 24]
      pts[base + 3] = [p[0] - dx * 4, p[1] + 46]
    }
  })
  return pts
}

export const POSES = {
  draw: { index: true },
  pause: { index: true, middle: true },
  erase: { index: true, middle: true, ring: true },
  resize: { thumb: true, index: true, middle: true, ring: true, little: true },
  select: { pinch: true },
}
