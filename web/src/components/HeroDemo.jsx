import { useMemo } from 'react'
import { HAND_CONNECTIONS } from '../lib/gestures.js'
import { handPose } from '../lib/pose.js'

// A looping illustration: a hand "writes" a line in the air. It is a drawing, not a recording.
const PATH = 'M96 330 C 150 190, 250 170, 285 270 S 340 395, 392 300 S 470 160, 548 238'
const DUR = '8s'
const COLORS = ['#ffb547', '#4da3ff', '#ff7ab0', '#5be38a']

export default function HeroDemo() {
  const pts = useMemo(() => handPose({ index: true }), [])
  const tip = pts[8]
  const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const handTransform = `translate(${-tip[0] * 0.95} ${-tip[1] * 0.95}) scale(0.95)`

  const hand = (
    <g transform={handTransform}>
      {HAND_CONNECTIONS.map(([a, b], i) => (
        <line key={i} x1={pts[a][0]} y1={pts[a][1]} x2={pts[b][0]} y2={pts[b][1]} stroke="#5be3e6" strokeWidth="3" strokeLinecap="round" opacity="0.9" />
      ))}
      {pts.map((p, i) => (
        <circle key={i} cx={p[0]} cy={p[1]} r="4" fill="#e9eef4" />
      ))}
      <circle cx={tip[0]} cy={tip[1]} r="11" fill="none" stroke="#ffb547" strokeWidth="2.5" />
    </g>
  )

  return (
    <div className="relative">
      <div className="absolute -inset-6 -z-10 rounded-[2rem] bg-[radial-gradient(60%_60%_at_60%_40%,rgba(255,181,71,0.10),transparent)]" aria-hidden="true" />
      <div className="overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl shadow-black/40">
        {/* window chrome */}
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <span className="size-2.5 rounded-full bg-line" /><span className="size-2.5 rounded-full bg-line" /><span className="size-2.5 rounded-full bg-line" />
          <span className="ml-3 text-xs text-mute">Studio</span>
        </div>
        <svg viewBox="0 0 640 480" className="dots block w-full bg-night" role="img" aria-label="Animated illustration: a hand skeleton draws an amber line in the air">
          {/* colour bar, same layout as the studio */}
          <g>
            <rect x="14" y="14" width="612" height="52" rx="14" fill="#101922" stroke="#223040" />
            {COLORS.map((c, i) => (
              <g key={c}>
                <circle cx={14 + 612 * ((i + 0.5) / 5)} cy="40" r="12" fill={c} />
                {i === 0 && <circle cx={14 + 612 * 0.1} cy="40" r="18" fill="none" stroke="#e9eef4" strokeWidth="2" />}
              </g>
            ))}
            <rect x={14 + 612 * 0.9 - 12} y="28" width="24" height="24" rx="6" fill="#e9eef4" />
          </g>

          <path d={PATH} fill="none" stroke="#ffb547" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" pathLength="1" strokeDasharray="1" strokeDashoffset={still ? 0 : 1}>
            {!still && (
              <>
                <animate attributeName="stroke-dashoffset" values="1;0;0;0" keyTimes="0;0.75;0.93;1" dur={DUR} repeatCount="indefinite" />
                <animate attributeName="opacity" values="1;1;0;0" keyTimes="0;0.9;0.98;1" dur={DUR} repeatCount="indefinite" />
              </>
            )}
          </path>

          {still ? (
            <g transform="translate(548 238)">{hand}</g>
          ) : (
            <g>
              <animateMotion path={PATH} keyPoints="0;1;1" keyTimes="0;0.75;1" calcMode="linear" dur={DUR} repeatCount="indefinite" rotate="0" />
              <animate attributeName="opacity" values="0;1;1;0;0" keyTimes="0;0.04;0.9;0.98;1" dur={DUR} repeatCount="indefinite" />
              {hand}
            </g>
          )}
        </svg>
        <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-xs text-mute">
          <span className="inline-flex items-center gap-2"><span className="size-2 rounded-full bg-lamp" /> Gesture: draw</span>
          <span>21 hand points tracked</span>
        </div>
      </div>
    </div>
  )
}
