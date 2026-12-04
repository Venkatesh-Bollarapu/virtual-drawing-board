import { HAND_CONNECTIONS } from '../lib/gestures.js'
import { handPose, POSES } from '../lib/pose.js'

/** Small skeleton illustration of a gesture. `name` is one of POSES, or pass `pose` flags directly. */
export default function HandGlyph({ name, pose, className = '', line = '#5be3e6', dot = '#e9eef4', width = 2.5 }) {
  const pts = handPose(pose ?? POSES[name])
  return (
    <svg viewBox="0 0 200 260" className={className} aria-hidden="true" fill="none">
      {HAND_CONNECTIONS.map(([a, b], i) => (
        <line key={i} x1={pts[a][0]} y1={pts[a][1]} x2={pts[b][0]} y2={pts[b][1]} stroke={line} strokeWidth={width} strokeLinecap="round" opacity="0.85" />
      ))}
      {pts.map((p, i) => (
        <circle key={i} cx={p[0]} cy={p[1]} r={[4, 8, 12, 16, 20].includes(i) ? 5 : 3.4} fill={dot} />
      ))}
    </svg>
  )
}
