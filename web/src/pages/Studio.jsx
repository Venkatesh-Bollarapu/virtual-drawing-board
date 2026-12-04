import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Camera, CameraOff, Download, Eraser, Eye, EyeOff, Loader2, MousePointer2, Trash2, Undo2 } from 'lucide-react'
import Logo from '../components/Logo.jsx'
import HandGlyph from '../components/HandGlyph.jsx'
import LowLightLab from '../components/LowLightLab.jsx'
import { Panel, Segmented, Switch } from '../components/ui.jsx'
import { getTracker } from '../lib/handTracker.js'
import { DrawingEngine, paintDot, paintErase, paintSegment, renderOps } from '../lib/drawingEngine.js'
import { GestureController, SLOTS, BRUSH_MIN, BRUSH_MAX } from '../lib/controller.js'
import { GESTURE_INFO, GestureStabilizer, HAND_CONNECTIONS, landmarksToPoints, ruleClassify, LM } from '../lib/gestures.js'
import { autoEnhance, meanBrightness } from '../lib/lowlight.js'

const W = 640
const H = 480
const BAR = 64
const SMOOTH = { low: 0.8, medium: 0.5, high: 0.3 }
const GUIDE = ['draw', 'pause', 'erase', 'resize', 'select']

function cameraMessage(e) {
  if (!window.isSecureContext) return 'The camera only works on HTTPS pages or on localhost.'
  if (e?.name === 'NotAllowedError') return 'Camera access was blocked. Allow the camera for this site in your browser’s address bar, then try again.'
  if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') return 'No camera was found. You can still draw with your mouse.'
  if (e?.name === 'NotReadableError') return 'The camera is being used by another app. Close it and try again.'
  return e?.message || 'The camera could not be started.'
}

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

function paintBar(ctx, slot) {
  const zone = W / SLOTS.length
  ctx.save()
  ctx.fillStyle = 'rgba(10,17,23,0.82)'
  ctx.beginPath(); ctx.roundRect(8, 8, W - 16, BAR - 14, 14); ctx.fill()
  ctx.strokeStyle = '#223040'; ctx.lineWidth = 1; ctx.stroke()
  SLOTS.forEach((s, i) => {
    const cx = zone * (i + 0.5), cy = 8 + (BAR - 14) / 2
    if (s.color) {
      ctx.fillStyle = s.color
      ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.fill()
    } else {
      ctx.fillStyle = '#e9eef4'
      ctx.beginPath(); ctx.roundRect(cx - 12, cy - 9, 24, 18, 5); ctx.fill()
      ctx.strokeStyle = '#0a1117'; ctx.lineWidth = 2
      ctx.beginPath(); ctx.moveTo(cx - 3, cy - 9); ctx.lineTo(cx - 3, cy + 9); ctx.stroke()
    }
    if (i === slot) {
      ctx.strokeStyle = '#e9eef4'; ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(cx, cy, 17, 0, Math.PI * 2); ctx.stroke()
    }
  })
  ctx.restore()
}

export default function Studio() {
  const initialTab = window.location.hash.includes('tab=lab') ? 'lab' : 'draw'
  const [tab, setTab] = useState(initialTab)
  const [cam, setCam] = useState('off') // off | starting | on | error
  const [model, setModel] = useState('idle') // idle | loading | ready | error
  const [problem, setProblem] = useState('')
  const [overlay, setOverlay] = useState(true)
  const [slot, setSlot] = useState(0)
  const [brush, setBrush] = useState(6)
  const [settings, setSettings] = useState({ lowlight: 'auto', method: 'gentle', smooth: 'medium', skeleton: true, camera: true })
  const [stats, setStats] = useState({ gesture: 'none', fps: 0, brightness: null, boosted: false, hand: false })

  const stage = useRef(null)
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const trackerRef = useRef(null)
  const R = useRef(null) // everything the animation loop needs, created once
  if (!R.current) {
    const engine = new DrawingEngine({ smoothing: SMOOTH.medium })
    const ink = document.createElement('canvas')
    ink.width = W; ink.height = H
    const frame = document.createElement('canvas')
    frame.width = W; frame.height = H
    const probe = document.createElement('canvas')
    probe.width = 80; probe.height = 60
    R.current = {
      engine,
      controller: new GestureController(engine, { width: W, height: H, barHeight: BAR }),
      stab: new GestureStabilizer(2),
      ink, inkCtx: ink.getContext('2d'),
      frame, frameCtx: frame.getContext('2d', { willReadFrequently: true }),
      probeCtx: probe.getContext('2d', { willReadFrequently: true }),
      pts: null, boosted: false, gesture: 'none', fps: 0, brightness: null, last: performance.now(), lastStat: 0,
      pointerDown: false,
    }
  }
  const settingsRef = useRef(settings); settingsRef.current = settings
  const tabRef = useRef(tab); tabRef.current = tab
  const camRef = useRef(cam); camRef.current = cam
  const modelRef = useRef(model); modelRef.current = model

  // ---- camera + model -------------------------------------------------------------------------------------
  const startAll = useCallback(async () => {
    setProblem('')
    setOverlay(false)
    if (!streamRef.current) {
      setCam('starting')
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false })
        streamRef.current = stream
        const v = videoRef.current
        v.srcObject = stream
        await v.play()
        setCam('on')
      } catch (e) {
        setCam('error'); setProblem(cameraMessage(e)); setOverlay(true)
        return
      }
    }
    if (!trackerRef.current) {
      setModel('loading')
      try {
        trackerRef.current = await getTracker()
        setModel('ready')
      } catch (e) {
        setModel('error'); setProblem(e.message)
      }
    }
  }, [])

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setCam('off')
    R.current.pts = null
    R.current.engine.release()
  }, [])

  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), [])

  // ---- main loop ------------------------------------------------------------------------------------------
  useEffect(() => {
    const r = R.current
    const ctx = stage.current.getContext('2d')
    let alive = true
    let raf

    const compose = () => {
      const s = settingsRef.current
      const live = camRef.current === 'on' && s.camera
      ctx.fillStyle = '#0b1218'
      ctx.fillRect(0, 0, W, H)
      if (live) {
        ctx.drawImage(r.frame, 0, 0)
        ctx.fillStyle = 'rgba(10,17,23,0.18)'
        ctx.fillRect(0, 0, W, H)
      }
      ctx.drawImage(r.ink, 0, 0)
      if (r.pts && s.skeleton) {
        ctx.save()
        ctx.strokeStyle = 'rgba(91,227,230,0.85)'; ctx.lineWidth = 2; ctx.lineCap = 'round'
        for (const [a, b] of HAND_CONNECTIONS) { ctx.beginPath(); ctx.moveTo(...r.pts[a]); ctx.lineTo(...r.pts[b]); ctx.stroke() }
        ctx.fillStyle = '#e9eef4'
        for (const p of r.pts) { ctx.beginPath(); ctx.arc(p[0], p[1], 2.6, 0, Math.PI * 2); ctx.fill() }
        ctx.restore()
      }
      if (r.pts) {
        const tip = r.pts[LM.INDEX_TIP]
        const c = SLOTS[r.controller.slot].color
        ctx.save()
        ctx.lineWidth = 2.5
        ctx.strokeStyle = c || '#e9eef4'
        ctx.beginPath(); ctx.arc(tip[0], tip[1], Math.max(8, r.controller.brush / 2 + 4), 0, Math.PI * 2); ctx.stroke()
        ctx.restore()
      }
      paintBar(ctx, r.controller.slot)
    }

    const tick = async () => {
      if (!alive) return
      const now = performance.now()
      const s = settingsRef.current
      r.engine.smoothing = SMOOTH[s.smooth]
      const tracker = trackerRef.current
      const v = videoRef.current

      if (camRef.current === 'on' && v && v.readyState >= 2 && tabRef.current === 'draw') {
        drawCover(r.frame.getContext('2d'), v)
        // brightness is measured on a tiny copy of the frame (cheap), the boost only runs when needed
        r.probeCtx.drawImage(r.frame, 0, 0, 80, 60)
        const small = r.probeCtx.getImageData(0, 0, 80, 60)
        r.brightness = meanBrightness(small, 1)
        r.boosted = false
        if (s.lowlight === 'on' || (s.lowlight === 'auto' && r.brightness < 90)) {
          const full = r.frameCtx.getImageData(0, 0, W, H)
          const { img } = autoEnhance(full, 'on', 90, s.method)
          r.frameCtx.putImageData(new ImageData(img.data, W, H), 0, 0)
          r.boosted = true
        }
        if (tracker) {
          const lm = await tracker.detect(r.frame)
          r.pts = lm ? landmarksToPoints(lm, W, H) : null
          const g = r.stab.update(r.pts ? ruleClassify(r.pts) : null)
          r.gesture = g
          const a = r.controller.update(g, r.pts)
          const ic = r.inkCtx
          if (a.kind === 'segment') paintSegment(ic, a.color, a.size, a.seg[0], a.seg[1])
          else if (a.kind === 'dot') paintDot(ic, a.color, a.size, a.at)
          else if (a.kind === 'erase') paintErase(ic, a.at, a.radius)
          else if (a.kind === 'slot') setSlot(a.slot)
          else if (a.kind === 'brush') setBrush(a.brush)
        }
      } else if (camRef.current !== 'on') {
        r.pts = null
      }

      compose()
      r.fps = r.fps ? r.fps * 0.9 + (1000 / Math.max(now - r.last, 1)) * 0.1 : 30
      r.last = now
      if (now - r.lastStat > 250) {
        r.lastStat = now
        setStats({ gesture: r.gesture, fps: Math.round(r.fps), brightness: r.brightness, boosted: r.boosted, hand: !!r.pts })
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => { alive = false; cancelAnimationFrame(raf) }
  }, [])

  // ---- actions --------------------------------------------------------------------------------------------
  const redraw = () => renderOps(R.current.inkCtx, R.current.engine.ops, W, H)
  const undo = useCallback(() => { R.current.engine.undo(); redraw() }, [])
  const clear = useCallback(() => { R.current.engine.clear(); redraw() }, [])
  const chooseSlot = (i) => { R.current.controller.slot = i; setSlot(i) }
  const chooseBrush = (b) => { R.current.controller.brush = b; setBrush(b) }
  const save = () => {
    const c = document.createElement('canvas')
    c.width = W; c.height = H
    const x = c.getContext('2d')
    x.fillStyle = '#0b1218'; x.fillRect(0, 0, W, H)
    x.drawImage(R.current.ink, 0, 0)
    c.toBlob((b) => {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(b)
      a.download = 'airink-drawing.png'
      a.click()
      URL.revokeObjectURL(a.href)
    })
  }

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo])

  // mouse / touch drawing, so the board works without a webcam too
  const point = (e) => {
    const b = stage.current.getBoundingClientRect()
    return [((e.clientX - b.left) / b.width) * W, ((e.clientY - b.top) / b.height) * H]
  }
  const onDown = (e) => {
    const [x, y] = point(e)
    if (y < BAR) { chooseSlot(Math.min(Math.floor((x / W) * SLOTS.length), SLOTS.length - 1)); return }
    stage.current.setPointerCapture(e.pointerId)
    R.current.pointerDown = true
    onMove(e)
  }
  const onMove = (e) => {
    const r = R.current
    if (!r.pointerDown) return
    const [x, y] = point(e)
    const c = r.controller
    if (c.isEraser) { r.engine.erase(x, y, c.brush * 1.5); paintErase(r.inkCtx, [x, y], c.brush * 1.5) }
    else {
      const color = SLOTS[c.slot].color
      const seg = r.engine.stroke(x, y, color, c.brush)
      if (seg) paintSegment(r.inkCtx, color, c.brush, seg[0], seg[1]); else paintDot(r.inkCtx, color, c.brush, [x, y])
    }
  }
  const onUp = () => { R.current.pointerDown = false; R.current.engine.release() }

  const set = (k) => (v) => setSettings((s) => ({ ...s, [k]: v }))
  // the lab recommends 'none' (leave the boost off), 'gentle' or 'full'
  const applyBoost = (id) => setSettings((s) => (id === 'none' ? { ...s, lowlight: 'off' } : { ...s, lowlight: 'auto', method: id }))
  const info = GESTURE_INFO[stats.gesture] ?? GESTURE_INFO.none
  const loading = cam === 'starting' || model === 'loading'
  const eraser = SLOTS[slot].color === null

  return (
    <div className="min-h-screen">
      <video ref={videoRef} playsInline muted className="hidden" />
      <header className="border-b border-line bg-night/80 backdrop-blur-lg">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4">
          <div className="flex items-center gap-4">
            <a href="#/" className="flex items-center gap-2 text-sm text-mute transition hover:text-chalk" aria-label="Back to home"><ArrowLeft size={18} /><span className="hidden sm:inline">Home</span></a>
            <Logo />
          </div>
          <div role="tablist" aria-label="Studio view" className="flex rounded-xl border border-line bg-panel p-1 text-sm">
            {[['draw', 'Draw'], ['lab', 'Low-light lab']].map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                className={`rounded-lg px-3.5 py-1.5 font-medium transition ${tab === id ? 'bg-raised text-chalk ring-1 ring-line' : 'text-mute hover:text-chalk'}`}>{label}</button>
            ))}
          </div>
          <div className="hidden w-28 justify-end sm:flex">
            {cam === 'on' && (
              <button onClick={stopCamera} className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-sm text-mute hover:text-chalk"><CameraOff size={16} /> Stop</button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">
        <div className={tab === 'draw' ? '' : 'hidden'}>
          <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
            <div>
              <div className="relative overflow-hidden rounded-2xl border border-line bg-night">
                <canvas
                  ref={stage} width={W} height={H}
                  onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
                  className="block aspect-[4/3] w-full touch-none select-none"
                  style={{ cursor: 'crosshair' }}
                  aria-label="Drawing board. Draw with your hand in front of the camera, or with the mouse."
                />
                {cam === 'on' && model === 'ready' && (
                  <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-night/80 px-3 py-1.5 text-sm backdrop-blur">
                    <span className={`size-2 rounded-full ${stats.hand ? 'bg-[#5be38a]' : 'bg-mute'}`} />
                    {stats.hand ? info.title : 'No hand in view'}
                  </div>
                )}
                {loading && (
                  <div className="absolute inset-0 grid place-items-center bg-night/85 p-6 text-center backdrop-blur-sm">
                    <div>
                      <Loader2 className="mx-auto animate-spin text-lamp" />
                      <p className="mt-3 font-medium">{cam === 'starting' ? 'Waiting for the camera…' : 'Loading hand tracking…'}</p>
                      <p className="mt-1 text-sm text-mute">{cam === 'starting' ? 'Allow camera access in the browser prompt.' : 'The first load downloads about 20 MB, then it is cached.'}</p>
                    </div>
                  </div>
                )}
                {overlay && !loading && cam !== 'on' && (
                  <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-night/80 p-4 backdrop-blur-sm sm:p-6">
                    <div className="max-w-sm text-center">
                      <HandGlyph name="draw" className="mx-auto hidden h-24 sm:block" />
                      <h1 className="font-display text-xl font-bold sm:mt-4 sm:text-2xl">Start drawing with your hand</h1>
                      <p className="mt-2 text-sm leading-snug text-mute">Your camera feed is processed in this tab and never uploaded.</p>
                      {problem && <p role="alert" className="mt-4 rounded-lg border border-[#ff9aa8]/40 bg-[#ff9aa8]/10 p-3 text-sm text-[#ffc2cb]">{problem}</p>}
                      <div className="mt-4 flex flex-col gap-2 sm:mt-5 sm:flex-row sm:justify-center">
                        <button onClick={startAll} className="inline-flex items-center justify-center gap-2 rounded-xl bg-lamp px-5 py-2.5 font-semibold text-night transition hover:bg-[#ffc56b]"><Camera size={18} /> {problem ? 'Try again' : 'Start camera'}</button>
                        <button onClick={() => setOverlay(false)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-line px-5 py-2.5 font-medium hover:bg-raised"><MousePointer2 size={18} /> Use mouse</button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
              {model === 'error' && <p role="alert" className="mt-3 text-sm text-[#ffc2cb]">{problem}</p>}

              {/* toolbar */}
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border border-line bg-panel px-4 py-3">
                <div className="flex items-center gap-2" role="radiogroup" aria-label="Colour">
                  {SLOTS.map((s, i) => (
                    <button key={s.id} role="radio" aria-checked={slot === i} aria-label={s.label} onClick={() => chooseSlot(i)}
                      className={`grid size-9 place-items-center rounded-full transition ${slot === i ? 'ring-2 ring-chalk ring-offset-2 ring-offset-panel' : 'hover:scale-105'}`}
                      style={{ background: s.color || '#e9eef4' }}>
                      {!s.color && <Eraser size={16} className="text-night" />}
                    </button>
                  ))}
                </div>
                <label className="flex min-w-40 flex-1 items-center gap-3 text-sm text-mute">
                  {eraser ? 'Eraser' : 'Brush'}
                  <input type="range" min={BRUSH_MIN} max={BRUSH_MAX} value={brush} onChange={(e) => chooseBrush(+e.target.value)} aria-label="Brush size" />
                  <span className="w-6 text-right text-chalk tabular-nums">{brush}</span>
                </label>
                <div className="flex items-center gap-1">
                  <button onClick={undo} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-raised" title="Undo (Ctrl+Z)"><Undo2 size={17} /> Undo</button>
                  <button onClick={clear} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-raised"><Trash2 size={17} /> Clear</button>
                  <button onClick={save} className="inline-flex items-center gap-2 rounded-lg bg-raised px-3 py-2 text-sm ring-1 ring-line hover:bg-line/60"><Download size={17} /> Save PNG</button>
                </div>
              </div>
            </div>

            <aside className="space-y-4" aria-label="Status and settings">
              <Panel>
                <p className="text-sm text-mute">Current gesture</p>
                <p className="mt-1 font-display text-3xl font-bold" aria-live="polite">{cam === 'on' && model === 'ready' ? (stats.hand ? info.title : 'No hand in view') : 'Camera off'}</p>
                <p className="mt-1 text-sm text-mute">{cam === 'on' && model === 'ready' ? info.hint : 'Start the camera to use gestures.'}</p>
                <dl className="mt-4 grid grid-cols-3 gap-2 text-sm">
                  {[
                    ['Speed', cam === 'on' && model === 'ready' ? `${stats.fps} fps` : '-'],
                    ['Brightness', stats.brightness != null && cam === 'on' ? Math.round(stats.brightness) : '-'],
                    ['Boost', cam === 'on' ? (stats.boosted ? 'On' : 'Off') : '-'],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-xl bg-night p-3">
                      <dt className="text-xs text-mute">{k}</dt>
                      <dd className={`mt-0.5 font-semibold tabular-nums ${k === 'Boost' && v === 'On' ? 'text-lamp' : ''}`}>{v}</dd>
                    </div>
                  ))}
                </dl>
              </Panel>

              <Panel title="Settings">
                <div className="space-y-4">
                  <div>
                    <p className="mb-2 text-sm text-mute">Low-light boost</p>
                    <Segmented label="Low-light boost" value={settings.lowlight} onChange={set('lowlight')} options={[{ value: 'auto', label: 'Auto' }, { value: 'on', label: 'Always' }, { value: 'off', label: 'Off' }]} />
                  </div>
                  {settings.lowlight !== 'off' && (
                    <div>
                      <p className="mb-2 text-sm text-mute">Boost strength</p>
                      <Segmented label="Boost strength" value={settings.method} onChange={set('method')} options={[{ value: 'gentle', label: 'Gentle' }, { value: 'full', label: 'Strong' }]} />
                    </div>
                  )}
                  <div>
                    <p className="mb-2 text-sm text-mute">Line smoothing</p>
                    <Segmented label="Line smoothing" value={settings.smooth} onChange={set('smooth')} options={[{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }]} />
                  </div>
                  <Switch label="Show hand skeleton" checked={settings.skeleton} onChange={set('skeleton')} />
                  <Switch label="Show camera picture" checked={settings.camera} onChange={set('camera')} />
                </div>
              </Panel>

              <Panel title="Gestures">
                <ul className="space-y-1">
                  {GUIDE.map((g) => {
                    const on = stats.gesture === g && stats.hand && cam === 'on'
                    return (
                      <li key={g} className={`flex items-center gap-3 rounded-xl p-2 transition ${on ? 'bg-raised ring-1 ring-lamp/50' : ''}`}>
                        <HandGlyph name={g} className="h-14 w-11 shrink-0" width={4} />
                        <div>
                          <p className="text-sm font-semibold">{GESTURE_INFO[g].title}</p>
                          <p className="text-xs leading-snug text-mute">{GESTURE_INFO[g].hint}</p>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </Panel>
            </aside>
          </div>
        </div>

        <div className={tab === 'lab' ? '' : 'hidden'}>
          <div className="mb-6 max-w-2xl">
            <h1 className="font-display text-3xl font-bold">Low-light lab</h1>
            <p className="mt-2 text-mute">Measure how well your own camera copes with a dim room, and find out whether Airink’s boost helps. It takes about 30 seconds. (To draw with gestures, use the Draw tab.)</p>
          </div>
          <LowLightLab videoRef={videoRef} cam={cam} startAll={startAll} active={tab === 'lab'} onApply={applyBoost} />
        </div>
      </main>
    </div>
  )
}
