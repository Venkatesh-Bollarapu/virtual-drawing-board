import { useEffect, useRef, useState } from 'react'
import { HAND_CONNECTIONS } from '../lib/gestures.js'
import { handPose } from '../lib/pose.js'
import { darken, enhance } from '../lib/lowlight.js'

const W = 640
const H = 400

// A drawn scene (not a photo). It is darkened and then brightened by the same functions the studio uses,
// so the slider shows what the boost really does to pixels.
function paintScene(ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, '#cdbfa6')
  g.addColorStop(1, '#8c9cab')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#e8eef2' // window
  ctx.fillRect(430, 40, 150, 170)
  ctx.strokeStyle = '#6d7a86'; ctx.lineWidth = 6
  ctx.strokeRect(430, 40, 150, 170)
  ctx.beginPath(); ctx.moveTo(505, 40); ctx.lineTo(505, 210); ctx.moveTo(430, 125); ctx.lineTo(580, 125); ctx.stroke()
  ctx.fillStyle = '#5f4b3a'; ctx.fillRect(0, 330, W, 70) // desk
  ctx.fillStyle = '#7a5f48'; ctx.fillRect(0, 330, W, 8)
  ctx.fillStyle = '#3f6b55'; ctx.beginPath(); ctx.ellipse(70, 300, 34, 46, 0, 0, Math.PI * 2); ctx.fill() // plant
  ctx.fillStyle = '#a5563e'; ctx.fillRect(48, 330 - 22, 44, 22)
  ctx.fillStyle = '#d9d2c3'; ctx.fillRect(200, 300, 120, 30) // book
  // hand, drawn with thick skin-coloured strokes
  const pts = handPose({ index: true }).map(([x, y]) => [180 + x * 1.15, 40 + y * 1.15])
  ctx.strokeStyle = '#d9a283'; ctx.lineCap = 'round'; ctx.lineWidth = 17
  for (const [a, b] of HAND_CONNECTIONS) { ctx.beginPath(); ctx.moveTo(pts[a][0], pts[a][1]); ctx.lineTo(pts[b][0], pts[b][1]); ctx.stroke() }
  ctx.fillStyle = '#d9a283'
  ctx.beginPath(); ctx.moveTo(pts[0][0] - 36, pts[0][1] + 6); ctx.lineTo(pts[5][0] - 12, pts[5][1]); ctx.lineTo(pts[17][0] + 12, pts[17][1]); ctx.lineTo(pts[0][0] + 36, pts[0][1] + 6); ctx.fill()
}

export default function BeforeAfter() {
  const canvas = useRef(null)
  const images = useRef(null)
  const [pos, setPos] = useState(50)

  const draw = (p) => {
    const c = canvas.current
    if (!c || !images.current) return
    const ctx = c.getContext('2d')
    ctx.putImageData(images.current.dark, 0, 0)
    const x = Math.round((p / 100) * W)
    const tmp = images.current.boostCanvas
    ctx.drawImage(tmp, x, 0, W - x, H, x, 0, W - x, H)
  }

  useEffect(() => {
    const off = document.createElement('canvas')
    off.width = W; off.height = H
    const octx = off.getContext('2d', { willReadFrequently: true })
    paintScene(octx)
    const original = octx.getImageData(0, 0, W, H)
    const dark = darken(original, 0.12, { noise: 5, seed: 3 })
    const boosted = enhance(dark)
    const darkData = new ImageData(dark.data, W, H)
    const boostCanvas = document.createElement('canvas')
    boostCanvas.width = W; boostCanvas.height = H
    boostCanvas.getContext('2d').putImageData(new ImageData(boosted.data, W, H), 0, 0)
    images.current = { dark: darkData, boostCanvas }
    draw(50)
  }, [])

  return (
    <figure>
      <div className="relative overflow-hidden rounded-2xl border border-line">
        <canvas ref={canvas} width={W} height={H} className="block w-full" role="img" aria-label="A dim room on the left half and the same room after the low-light boost on the right half" />
        <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-chalk/90" style={{ left: `${pos}%` }}>
          <span className="absolute top-1/2 left-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-chalk text-night shadow-lg">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m9 7-5 5 5 5M15 7l5 5-5 5" /></svg>
          </span>
        </div>
        <span className="absolute top-3 left-3 rounded-full bg-night/80 px-3 py-1 text-xs font-medium text-chalk backdrop-blur">Dim room</span>
        <span className="absolute top-3 right-3 rounded-full bg-lamp px-3 py-1 text-xs font-semibold text-night">After boost</span>
        <input
          type="range" min="0" max="100" value={pos} aria-label="Compare dim room and boosted result"
          onChange={(e) => { const v = +e.target.value; setPos(v); draw(v) }}
          className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
        />
      </div>
      <figcaption className="mt-3 text-sm text-mute">
        A drawn scene at 12% brightness with camera-style noise, then brightened by the same code the studio runs. For real numbers on your own camera, use the low-light lab.
      </figcaption>
    </figure>
  )
}
