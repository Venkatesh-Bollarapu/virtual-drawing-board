import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Camera, Check, CheckCircle2, Copy, Download, Play, RotateCcw } from 'lucide-react'
import { getTracker } from '../lib/handTracker.js'
import { HAND_CONNECTIONS } from '../lib/gestures.js'
import { MIN_RELIABLE_FRAMES, recommend, rowsToCsv, rowsToMarkdown, runBenchmark } from '../lib/benchmark.js'
import { Panel } from './ui.jsx'

const W = 640
const H = 480
const FRAMES = 30
const INTERVAL = 250
const COLORS = { none: '#6f86a3', gentle: '#5be3e6', full: '#ffb547' }

function drawCover(ctx, video) {
  const vw = video.videoWidth || W
  const vh = video.videoHeight || H
  const s = Math.max(W / vw, H / vh)
  const sw = W / s
  const sh = H / s
  ctx.save()
  ctx.translate(W, 0)
  ctx.scale(-1, 1)
  ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, W, H)
  ctx.restore()
}

function Chart({ rows, variants }) {
  const cw = 560, ch = 250, pad = { l: 40, r: 10, t: 24, b: 44 }
  const iw = cw - pad.l - pad.r
  const ih = ch - pad.t - pad.b
  const group = iw / rows.length
  const bw = Math.min(26, group / (variants.length + 1))
  const y = (v) => pad.t + ih * (1 - v)
  return (
    <svg viewBox={`0 0 ${cw} ${ch}`} className="w-full" role="img" aria-label="Hand found rate at each brightness level for each boost strategy">
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={cw - pad.r} y1={y(t)} y2={y(t)} stroke="#223040" />
          <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#8a9bb0">{t * 100}%</text>
        </g>
      ))}
      {rows.map((r, i) => {
        const cx = pad.l + group * (i + 0.5)
        const start = cx - (variants.length * bw + (variants.length - 1) * 3) / 2
        return (
          <g key={r.level}>
            {variants.map((v, k) => {
              const x = start + k * (bw + 3)
              const val = r.rates[v.id]
              return (
                <g key={v.id}>
                  <rect x={x} y={y(val)} width={bw} height={Math.max(ih * val, 0)} rx="3" fill={COLORS[v.id]} />
                  <text x={x + bw / 2} y={y(val) - 5} textAnchor="middle" fontSize="10.5" fill="#e9eef4">{Math.round(val * 100)}</text>
                </g>
              )
            })}
            <text x={cx} y={ch - 22} textAnchor="middle" fontSize="12" fill="#e9eef4">{Math.round(r.level * 100)}%</text>
            <text x={cx} y={ch - 8} textAnchor="middle" fontSize="10" fill="#8a9bb0">gray {r.brightness.toFixed(0)}</text>
          </g>
        )
      })}
    </svg>
  )
}

export default function LowLightLab({ videoRef, cam, startAll, active, onApply }) {
  const preview = useRef(null)
  const [phase, setPhase] = useState('ready') // ready | capturing | running | done | error
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState(null)
  const [msg, setMsg] = useState('')
  const [copied, setCopied] = useState(false)
  const [applied, setApplied] = useState(false)
  const [handSeen, setHandSeen] = useState(null) // null = checking, true / false
  const phaseRef = useRef(phase)
  const lmRef = useRef(null) // latest hand landmarks, drawn over the preview
  phaseRef.current = phase

  // live preview, plus a quick check that a hand is visible before recording
  useEffect(() => {
    if (!active || cam !== 'on') return
    let raf, alive = true
    const clean = document.createElement('canvas')
    clean.width = W; clean.height = H
    const ctx = preview.current.getContext('2d')
    const loop = () => {
      const v = videoRef.current
      if (v && v.readyState >= 2) drawCover(ctx, v)
      const lm = lmRef.current
      if (lm && phaseRef.current !== 'capturing' && phaseRef.current !== 'running') {
        ctx.save()
        ctx.strokeStyle = 'rgba(91,227,230,0.95)'; ctx.lineWidth = 3; ctx.lineCap = 'round'
        for (const [a, b] of HAND_CONNECTIONS) { ctx.beginPath(); ctx.moveTo(lm[a].x * W, lm[a].y * H); ctx.lineTo(lm[b].x * W, lm[b].y * H); ctx.stroke() }
        ctx.fillStyle = '#fff'
        for (const p of lm) { ctx.beginPath(); ctx.arc(p.x * W, p.y * H, 3.5, 0, Math.PI * 2); ctx.fill() }
        ctx.restore()
      }
      raf = requestAnimationFrame(loop)
    }
    loop()
    ;(async () => {
      const tracker = await getTracker().catch(() => null)
      while (alive && tracker) {
        if (phaseRef.current === 'ready' || phaseRef.current === 'done' || phaseRef.current === 'error') {
          try {
            // detect on a clean copy of the camera frame (without the skeleton drawn on top)
            const v = videoRef.current
            if (v && v.readyState >= 2) {
              drawCover(clean.getContext('2d'), v)
              const lm = await tracker.detect(clean, { reset: true })
              lmRef.current = lm
              setHandSeen(!!lm)
            }
          } catch { /* ignore */ }
        } else lmRef.current = null
        await new Promise((r) => setTimeout(r, 60))
      }
    })()
    return () => { alive = false; cancelAnimationFrame(raf) }
  }, [active, cam, videoRef])

  async function start() {
    setResult(null); setMsg(''); setApplied(false)
    try {
      setPhase('capturing')
      setProgress(0)
      const tracker = await getTracker()
      const frames = []
      const c = document.createElement('canvas')
      c.width = W; c.height = H
      const ctx = c.getContext('2d', { willReadFrequently: true })
      for (let i = 0; i < FRAMES; i++) {
        drawCover(ctx, videoRef.current)
        frames.push(ctx.getImageData(0, 0, W, H))
        setProgress((i + 1) / FRAMES)
        await new Promise((r) => setTimeout(r, INTERVAL))
      }
      setPhase('running')
      setProgress(0)
      const dc = document.createElement('canvas')
      dc.width = W; dc.height = H
      const dctx = dc.getContext('2d')
      const detect = async (img) => {
        dctx.putImageData(new ImageData(img.data, img.width, img.height), 0, 0)
        return !!(await tracker.detect(dc, { reset: true }))
      }
      const res = await runBenchmark(frames, detect, { onProgress: (d, t) => setProgress(d / t) })
      if (res.framesUsable === 0) {
        setMsg('No hand was found in the recorded frames. Hold your open hand in front of the camera, with your fingers spread, and run it again.')
        setPhase('error')
        return
      }
      setResult({ ...res, rec: recommend(res.rows, res.variants) })
      setPhase('done')
    } catch (e) {
      setMsg(e.message || 'Something went wrong while measuring.')
      setPhase('error')
    }
  }

  const copy = async () => {
    await navigator.clipboard?.writeText(rowsToMarkdown(result.rows, result.variants))
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }
  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([rowsToCsv(result.rows, result.variants)], { type: 'text/csv' }))
    a.download = 'airink-lowlight-results.csv'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const busy = phase === 'capturing' || phase === 'running'
  const label = (id) => result?.variants.find((v) => v.id === id)?.label ?? id
  const dim = result?.rows.filter((r) => r.level <= 0.3) ?? []
  const avg = (id) => (dim.length ? dim.reduce((a, r) => a + r.rates[id], 0) / dim.length : 0)
  const pct = (x) => `${Math.round(x * 100)}%`
  const lowSample = result && result.framesUsable < MIN_RELIABLE_FRAMES

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
      <div className="space-y-4">
        <div className="relative overflow-hidden rounded-2xl border border-line bg-night">
          <canvas ref={preview} width={W} height={H} className="block aspect-[4/3] w-full" aria-label="Camera preview" />
          {cam === 'on' && !busy && (
            <div className={`absolute top-3 left-3 flex items-center gap-2 rounded-full px-3 py-1.5 text-sm backdrop-blur ${handSeen ? 'bg-[#16331f]/90 text-[#9be8b2]' : 'bg-night/85 text-mute'}`}>
              <span className={`size-2 rounded-full ${handSeen ? 'bg-[#5be38a]' : 'bg-mute'}`} />
              {handSeen === null ? 'Loading hand tracking…' : handSeen ? 'Hand found. Good to record' : 'No hand found yet'}
            </div>
          )}
          {cam !== 'on' && (
            <div className="absolute inset-0 grid place-items-center bg-night/90 p-6 text-center">
              <div>
                <p className="mx-auto max-w-xs text-sm text-mute">The lab uses a few seconds of your camera. Frames stay on this device.</p>
                <button onClick={startAll} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-lamp px-4 py-2.5 text-sm font-semibold text-night"><Camera size={16} /> Start camera</button>
              </div>
            </div>
          )}
          {busy && (
            <div className="absolute inset-x-0 bottom-0 bg-night/85 p-4 backdrop-blur">
              <p className="mb-2 text-sm">{phase === 'capturing' ? 'Keep your open palm in view and move it slowly…' : 'Darkening the frames and looking for your hand…'}</p>
              <div className="h-1.5 overflow-hidden rounded-full bg-line"><div className="h-full bg-lamp transition-all" style={{ width: `${progress * 100}%` }} /></div>
            </div>
          )}
        </div>
        <button disabled={cam !== 'on' || busy} onClick={start} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-lamp px-5 py-3 font-semibold text-night transition hover:bg-[#ffc56b]">
          {result ? <RotateCcw size={18} /> : <Play size={18} />} {result ? 'Run it again' : `Record ${Math.round((FRAMES * INTERVAL) / 1000)} seconds and measure`}
        </button>
        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-mute">
          <li>Sit in a well-lit room. The lab darkens your frames in software, so it needs a clear picture to start from.</li>
          <li>Show an <b className="font-medium text-chalk">open palm</b>, fingers spread, a little away from your face. A fist or a hand covering your face is hard to find even in good light.</li>
          <li>Wait for the green “Hand found” badge, then press the button.</li>
        </ul>
      </div>

      <Panel title="Results" className="min-h-72">
        {phase === 'error' && <p className="text-[15px] text-[#ff9aa8]">{msg}</p>}
        {!result && phase !== 'error' && (
          <div className="text-[15px] leading-relaxed text-mute">
            <p>You will get a chart like this, measured on your own camera:</p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5">
              <li>The room is darkened to 50%, 30%, 15% and 8% of its brightness, with camera-style grain added.</li>
              <li>For each level it counts the frames in which a hand is still found: with no boost, a gentle boost and a strong boost.</li>
              <li>Only frames where your hand was found at full brightness are counted.</li>
              <li>Then it tells you which setting to use. If no boost helps, it says so.</li>
            </ul>
          </div>
        )}
        {result && (
          <div>
            {lowSample && (
              <div className="mb-4 flex gap-3 rounded-xl border border-lamp/40 bg-lamp/10 p-3 text-sm">
                <AlertTriangle size={18} className="mt-0.5 shrink-0 text-lamp" />
                <p>Only {result.framesUsable} of {result.framesCaptured} frames had a clear hand, so these numbers are rough. Run it again with an open palm in view.</p>
              </div>
            )}
            <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
              {result.variants.map((v) => (
                <span key={v.id} className="inline-flex items-center gap-2"><span className="size-3 rounded-sm" style={{ background: COLORS[v.id] }} /> {v.label}</span>
              ))}
              <span className="text-mute">Hand found, % of frames</span>
            </div>
            <Chart rows={result.rows} variants={result.variants} />

            <div className="mt-4 rounded-xl border border-line bg-night p-4">
              <p className="flex items-center gap-2 font-semibold"><CheckCircle2 size={18} className="text-[#5be38a]" />
                {result.rec.id === 'none' ? 'Recommendation: keep the boost off' : `Recommendation: use the ${label(result.rec.id).toLowerCase()}`}
              </p>
              <p className="mt-1.5 text-[15px] leading-relaxed text-mute">
                In dim light (30% brightness and darker) a hand was found in {pct(avg('none'))} of frames with no boost
                {result.variants.filter((v) => v.id !== 'none').map((v) => `, ${pct(avg(v.id))} with the ${v.label.toLowerCase()}`).join('')}.
                {result.rec.id === 'none' ? ' None of the boosts beat the plain picture by a clear margin on your camera, so the detector is already coping with the dark.' : ''}
              </p>
              <button
                onClick={() => { onApply(result.rec.id); setApplied(true) }}
                className="mt-3 inline-flex items-center gap-2 rounded-lg bg-lamp px-3.5 py-2 text-sm font-semibold text-night hover:bg-[#ffc56b]"
              >
                {applied ? <Check size={16} /> : null} {applied ? 'Applied to the studio' : 'Apply this to the studio'}
              </button>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-mute">
              Measured on {result.framesUsable} of {result.framesCaptured} frames from this device. “Found” means the detector returned a hand; it is not a measure of how accurate the landmarks are. Results vary with camera, lighting and distance, so quote them as measured on your own setup.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button onClick={copy} className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm hover:bg-raised">{copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy as table'}</button>
              <button onClick={download} className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm hover:bg-raised"><Download size={16} /> Download CSV</button>
            </div>
          </div>
        )}
      </Panel>
    </div>
  )
}
