import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Camera, CameraOff, Download, Eraser, Loader2, MousePointer2, Trash2, Undo2 } from 'lucide-react'
import Logo from '../components/Logo.jsx'
import HandGlyph from '../components/HandGlyph.jsx'
import LowLightLab from '../components/LowLightLab.jsx'
import ServerGate, { useServer } from '../components/ServerGate.jsx'
import { Panel, Segmented, Switch } from '../components/ui.jsx'
import { api, canvasBlob, clientId } from '../lib/api.js'
import { GESTURE_INFO, HAND_CONNECTIONS } from '../lib/gestures.js'

// The page only shows the camera and the drawing. The Python server (board_server.py) finds the hand, reads the
// gesture and draws the lines (for hand, mouse and touch alike); this page sends it camera pictures and mouse moves
// and paints what comes back.

const W = 640
const H = 480
const SLOTS = [
  { id: 'blue', label: 'Blue', color: '#0000ff' },
  { id: 'pink', label: 'Pink', color: '#ffc0cb' },
  { id: 'green', label: 'Green', color: '#00ff00' },
  { id: 'eraser', label: 'Eraser', color: null },
]
const BRUSH_MIN = 2
const BRUSH_MAX = 25
const BAR = 96                                         // height of the colour bar (0.2 x 480), set by the server
const SMOOTH = { low: 0.8, medium: 0.5, high: 0.3 }   // the server's --alpha: how far the line follows the fingertip each picture
const GUIDE = ['draw', 'pause', 'erase', 'resize', 'select']
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// The colour bar is the page's own control (the Python server only decides which colour is picked, by a pinch or a click).
function drawBar(ctx, sel) {
  ctx.save()
  ctx.fillStyle = 'rgba(10,17,23,0.78)'
  ctx.fillRect(0, 0, W, BAR)
  ctx.fillStyle = 'rgba(255,255,255,0.12)'
  ctx.fillRect(0, BAR - 1, W, 1)
  SLOTS.forEach((sl, i) => {
    const cx = ((i + 0.5) * W) / SLOTS.length
    const cy = 38
    const on = i === sel
    const rad = on ? 28 : 23
    if (on) { ctx.strokeStyle = '#e9eef4'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy, rad + 6, 0, Math.PI * 2); ctx.stroke() }
    if (sl.color) {
      ctx.fillStyle = sl.color
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.5; ctx.stroke()
    } else {                                               // eraser: a light block with a slanted edge
      ctx.fillStyle = '#e9eef4'
      ctx.beginPath(); ctx.roundRect(cx - rad, cy - rad * 0.7, rad * 2, rad * 1.4, 6); ctx.fill()
      ctx.fillStyle = '#9aa7b6'
      ctx.beginPath(); ctx.moveTo(cx - rad * 0.1, cy - rad * 0.7); ctx.lineTo(cx + rad, cy - rad * 0.7); ctx.lineTo(cx + rad, cy + rad * 0.7); ctx.lineTo(cx - rad * 0.55, cy + rad * 0.7); ctx.closePath(); ctx.fill()
    }
    ctx.fillStyle = on ? '#e9eef4' : '#9aa7b6'
    ctx.font = '600 13px Inter, system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(sl.label, cx, BAR - 10)
  })
  ctx.restore()
}

function cameraMessage(e) {
  if (!window.isSecureContext) return 'The camera only works on HTTPS pages or on localhost.'
  if (e?.name === 'NotAllowedError') return 'Camera access was blocked. Allow the camera for this site in your browser’s address bar, then try again.'
  if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') return 'No camera was found. You can still draw with your mouse.'
  if (e?.name === 'NotReadableError') return 'The camera is being used by another app. Close it and try again.'
  return e?.message || 'The camera could not be started.'
}

/** Draws the camera picture cropped to fill W x H, optionally mirrored (the server mirrors its own copy, so this view matches it). */
function drawCover(ctx, video, mirror) {
  const vw = video.videoWidth || W
  const vh = video.videoHeight || H
  const s = Math.max(W / vw, H / vh)
  const sw = W / s
  const sh = H / s
  ctx.save()
  if (mirror) { ctx.translate(W, 0); ctx.scale(-1, 1) }
  ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, W, H)
  ctx.restore()
}

export default function Studio() {
  const [tab, setTab] = useState(window.location.hash.includes('tab=lab') ? 'lab' : 'draw')
  const [server, recheck] = useServer()
  const ready = server.phase === 'ready'
  const [cam, setCam] = useState('off') // off | starting | on | error
  const [problem, setProblem] = useState('')
  const [overlay, setOverlay] = useState(true)
  const [slot, setSlot] = useState(0)
  const [brush, setBrush] = useState(6)
  const [settings, setSettings] = useState({ lowlight: 'auto', method: 'gentle', smooth: 'medium', skeleton: true, camera: true })
  const [canUndo, setCanUndo] = useState(false)
  const [stats, setStats] = useState({ gesture: 'none', hand: false, ms: 0, fps: 0, brightness: null, boosted: false })
  const [note, setNote] = useState('')

  const stage = useRef(null)
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const R = useRef({ ver: '', canvas: null, chain: Promise.resolve(), latest: null, userSetAt: 0, fps: 0, trail: [], queue: [], busy: false, down: false, startNext: false, endNext: false, stroke: 0 })
  const CLIENT = useRef(clientId()).current
  const settingsRef = useRef(settings); settingsRef.current = settings
  const camRef = useRef(cam); camRef.current = cam
  const slotRef = useRef(slot); slotRef.current = slot
  const brushRef = useRef(brush); brushRef.current = brush

  // ---- what the server says about the board (used by every request below) ----------------------------------
  const apply = useCallback((res, { tools = false, done } = {}) => {
    const r = R.current
    setCanUndo(!!res.canUndo)
    if (tools) { setSlot(res.slot); setBrush(res.brush) }
    // answers are applied one after another, in the order they arrived
    r.chain = r.chain.then(() => new Promise((resolve) => {
      const finish = () => { done?.(); resolve() }
      if (res.kind === 'none') { r.ver = r.ver === res.base ? res.ver : ''; finish(); return }
      if (res.kind === 'delta' && r.ver !== res.base) { r.ver = ''; finish(); return }   // missed a step: ask for the whole drawing next time
      const img = new Image()
      img.onload = () => {
        if (!r.canvas) { r.canvas = document.createElement('canvas'); r.canvas.width = res.width; r.canvas.height = res.height }
        const ctx = r.canvas.getContext('2d')
        const [x, y, x1, y1] = res.kind === 'full' ? [0, 0, res.width, res.height] : res.rect
        ctx.clearRect(x, y, x1 - x, y1 - y)
        ctx.drawImage(img, x, y)
        r.ver = res.ver
        finish()
      }
      img.onerror = () => { r.ver = ''; finish() }
      img.src = res.board
    }))
  }, [])

  // show the empty board and colour bar right away, even before the camera is on (so the mouse works too)
  useEffect(() => {
    if (!ready) return
    api.board(CLIENT).then((res) => apply(res, { tools: true })).catch((e) => setNote(e.message))
  }, [ready, CLIENT, apply])

  // ---- camera ---------------------------------------------------------------------------------------------
  const startAll = useCallback(async () => {
    setProblem(''); setOverlay(false)
    if (streamRef.current) return
    setCam('starting')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false })
      streamRef.current = stream
      videoRef.current.srcObject = stream
      await videoRef.current.play()
      setCam('on')
    } catch (e) {
      setCam('error'); setProblem(cameraMessage(e)); setOverlay(true)
    }
  }, [])

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setCam('off')
    R.current.latest = null
  }, [])
  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), [])

  // ---- ask the Python server about each camera picture ----------------------------------------------------------
  useEffect(() => {
    if (!ready || cam !== 'on' || tab !== 'draw') return
    let alive = true
    const cap = document.createElement('canvas'); cap.width = W; cap.height = H
    const cctx = cap.getContext('2d', { willReadFrequently: true })
    const r = R.current
    ;(async () => {
      while (alive) {
        const v = videoRef.current
        if (!v || v.readyState < 2) { await sleep(60); continue }
        drawCover(cctx, v, false)
        const s = settingsRef.current
        const send = { client: CLIENT, lowlight_mode: s.lowlight, lowlight_method: s.method, alpha: SMOOTH[s.smooth], ver: r.ver }
        const t0 = performance.now()
        let res
        try {
          res = await api.frame(await canvasBlob(cap), send)
          setNote('')
        } catch (e) { setNote(e.message); await sleep(1000); continue }
        if (!alive) break
        const now = performance.now()
        apply(res, { tools: now - r.userSetAt > 900 })                 // colours picked by a pinch show up here
        r.latest = { points: res.points, tip: res.tip, at: now, found: res.handFound }
        r.fps = r.fps ? r.fps * 0.8 + (1000 / Math.max(now - t0, 1)) * 0.2 : 1000 / Math.max(now - t0, 1)
        setStats({ gesture: res.gesture, hand: res.handFound, ms: Math.round(now - t0), fps: Math.round(r.fps * 10) / 10, brightness: res.brightness, boosted: res.boosted })
        await sleep(20)
      }
    })()
    return () => { alive = false }
  }, [ready, cam, tab, CLIENT, apply])

  // ---- what is on screen: the camera at full speed, with the Python drawing and hand on top -----------------
  useEffect(() => {
    if (!ready) return
    const ctx = stage.current.getContext('2d')
    let raf
    const frame = () => {
      const r = R.current
      const s = settingsRef.current
      const v = videoRef.current
      ctx.fillStyle = '#0b1218'
      ctx.fillRect(0, 0, W, H)
      if (camRef.current === 'on' && s.camera && v && v.readyState >= 2) {
        drawCover(ctx, v, true)
        ctx.fillStyle = 'rgba(10,17,23,0.18)'
        ctx.fillRect(0, 0, W, H)
      }
      if (r.canvas) ctx.drawImage(r.canvas, 0, 0)
      // a thin line for the mouse stroke the server has not answered yet; Python draws the real one
      ctx.save()
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'
      for (let i = 1; i < r.trail.length; i++) {
        const a = r.trail[i - 1], b = r.trail[i]
        if (a.s !== b.s || !a.c) continue
        ctx.strokeStyle = a.c; ctx.lineWidth = a.z
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
      }
      ctx.restore()
      drawBar(ctx, slotRef.current)
      const l = r.latest
      if (l && l.points && performance.now() - l.at < 1500) {      // old hands are not kept when the server stops answering
        if (s.skeleton) {
          ctx.save()
          ctx.strokeStyle = 'rgba(91,227,230,0.85)'; ctx.lineWidth = 2; ctx.lineCap = 'round'
          for (const [a, b] of HAND_CONNECTIONS) { ctx.beginPath(); ctx.moveTo(...l.points[a]); ctx.lineTo(...l.points[b]); ctx.stroke() }
          ctx.fillStyle = '#e9eef4'
          for (const p of l.points) { ctx.beginPath(); ctx.arc(p[0], p[1], 2.6, 0, Math.PI * 2); ctx.fill() }
          ctx.restore()
        }
        if (l.tip) {
          ctx.save()
          ctx.lineWidth = 2.5; ctx.strokeStyle = SLOTS[slotRef.current].color || '#e9eef4'
          ctx.beginPath(); ctx.arc(l.tip[0], l.tip[1], Math.max(8, brushRef.current / 2 + 4), 0, Math.PI * 2); ctx.stroke()
          ctx.restore()
        }
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [ready])

  // ---- actions --------------------------------------------------------------------------------------------
  const chooseSlot = (i) => { R.current.userSetAt = performance.now(); setSlot(i); api.tool(CLIENT, { slot: i, ver: R.current.ver }).then((res) => apply(res)).catch((e) => setNote(e.message)) }
  const chooseBrush = (b) => { R.current.userSetAt = performance.now(); setBrush(b); api.tool(CLIENT, { brush: b }).catch((e) => setNote(e.message)) }
  const run = async (fn) => { try { apply(await fn(R.current.ver)); setNote('') } catch (e) { setNote(e.message) } }
  const undo = useCallback(() => run((ver) => api.undo(CLIENT, ver)), [CLIENT, apply])      // eslint-disable-line react-hooks/exhaustive-deps
  const clear = () => run((ver) => api.clear(CLIENT, ver))
  const save = async () => {
    try {
      const blob = await api.save(CLIENT)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = 'airink-drawing.png'
      a.click()
      URL.revokeObjectURL(a.href)
      setNote('')
    } catch (e) { setNote(e.message) }
  }

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo])

  // ---- mouse / touch: the points are sent to the Python server, which draws the line -----------------------
  const point = (e) => {
    const b = stage.current.getBoundingClientRect()
    return [((e.clientX - b.left) / b.width) * W, ((e.clientY - b.top) / b.height) * H]
  }
  const flush = async () => {
    const r = R.current
    if (r.busy || (!r.queue.length && !r.endNext)) return
    r.busy = true
    const batch = r.queue; r.queue = []
    const flags = { start: r.startNext, end: r.endNext && !r.down }
    r.startNext = false
    if (flags.end) r.endNext = false
    try {
      apply(await api.pen(CLIENT, batch.map((p) => [p.x, p.y]), flags, r.ver), {
        done: () => {                                          // the real line is on the board now: drop the preview of it
          batch.forEach((p) => { p.done = true })
          const last = batch[batch.length - 1]
          r.trail = r.trail.filter((p) => !p.done || (p === last && !flags.end))   // keep one point so the next piece joins on
        },
      })
      setNote('')
    } catch (e) { setNote(e.message); r.trail = [] }
    r.busy = false
    flush()
  }
  const onDown = (e) => {
    const [x, y] = point(e)
    if (y < BAR) { chooseSlot(Math.min(Math.floor((x / W) * SLOTS.length), SLOTS.length - 1)); return }
    stage.current.setPointerCapture(e.pointerId)
    const r = R.current
    r.down = true; r.startNext = true; r.stroke += 1
    const p = { x, y, s: r.stroke, c: SLOTS[slotRef.current].color, z: brushRef.current }
    r.queue.push(p); r.trail.push(p)
    flush()
  }
  const onMove = (e) => {
    const r = R.current
    if (!r.down) return
    const [x, y] = point(e)
    const p = { x, y, s: r.stroke, c: SLOTS[slotRef.current].color, z: brushRef.current }
    r.queue.push(p); r.trail.push(p)
    flush()
  }
  const onUp = () => {
    const r = R.current
    if (!r.down) return
    r.down = false; r.endNext = true
    flush()
  }

  const set = (k) => (v) => setSettings((s) => ({ ...s, [k]: v }))
  // the lab recommends 'none' (leave the boost off), 'gentle' or 'full'
  const applyBoost = (id) => setSettings((s) => (id === 'none' ? { ...s, lowlight: 'off' } : { ...s, lowlight: 'auto', method: id }))
  const info = GESTURE_INFO[stats.gesture] ?? GESTURE_INFO.none
  const eraser = SLOTS[slot].color === null
  const live = cam === 'on'

  return (
    <div className="min-h-screen">
      <video ref={videoRef} playsInline muted className="hidden" />
      <header className="border-b border-line bg-night/80 backdrop-blur-lg">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:h-16 sm:flex-nowrap sm:py-0">
          <div className="flex items-center gap-4">
            <a href="#/" className="flex items-center gap-2 text-sm text-mute transition hover:text-chalk" aria-label="Back to home"><ArrowLeft size={18} /><span className="hidden sm:inline">Home</span></a>
            <Logo />
          </div>
          {ready && (
            <div role="tablist" aria-label="Studio view" className="order-last flex w-full rounded-xl border border-line bg-panel p-1 text-sm sm:order-none sm:w-auto">
              {[['draw', 'Draw'], ['lab', 'Low-light lab']].map(([id, label]) => (
                <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                  className={`flex-1 rounded-lg px-3.5 py-1.5 font-medium transition sm:flex-none ${tab === id ? 'bg-raised text-chalk ring-1 ring-line' : 'text-mute hover:text-chalk'}`}>{label}</button>
              ))}
            </div>
          )}
          <div className="flex items-center justify-end gap-2">
            <span role="status" className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium ${ready ? 'border-[#5be38a]/30 bg-[#5be38a]/10 text-[#9be8b2]' : 'border-lamp/30 bg-lamp/10 text-lamp'}`}>
              <span className={`size-2 rounded-full ${ready ? 'bg-[#5be38a]' : 'bg-lamp'}`} />
              {ready ? 'Python server connected' : server.phase === 'offline' ? 'Server not answering' : server.phase === 'loading' ? 'Loading hand tracker' : 'Checking…'}
            </span>
            {live && (
              <button onClick={stopCamera} className="hidden items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-sm text-mute hover:text-chalk sm:inline-flex"><CameraOff size={16} /> Stop</button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">
        {!ready ? <ServerGate phase={server.phase} onRetry={recheck} /> : (
          <>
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
                    {live && (
                      <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-night/80 px-3 py-1.5 text-sm backdrop-blur">
                        <span className={`size-2 rounded-full ${stats.hand ? 'bg-[#5be38a]' : 'bg-mute'}`} />
                        {stats.hand ? info.title : 'No hand in view'}
                      </div>
                    )}
                    {cam === 'starting' && (
                      <div className="absolute inset-0 grid place-items-center bg-night/85 p-6 text-center backdrop-blur-sm">
                        <div>
                          <Loader2 className="mx-auto animate-spin text-lamp" />
                          <p className="mt-3 font-medium">Waiting for the camera…</p>
                          <p className="mt-1 text-sm text-mute">Allow camera access in the browser prompt.</p>
                        </div>
                      </div>
                    )}
                    {overlay && cam !== 'starting' && !live && (
                      <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-night/80 p-4 backdrop-blur-sm sm:p-6">
                        <div className="max-w-sm text-center">
                          <HandGlyph name="draw" className="mx-auto hidden h-24 sm:block" />
                          <h1 className="font-display text-xl font-bold sm:mt-4 sm:text-2xl">Start drawing with your hand</h1>
                          <p className="mt-2 text-sm leading-snug text-mute">Each camera picture is sent to the Python server, which finds your hand and draws the line. Pictures are processed in memory and not saved. No camera? Draw with the mouse.</p>
                          {problem && <p role="alert" className="mt-4 rounded-lg border border-[#ff9aa8]/40 bg-[#ff9aa8]/10 p-3 text-sm text-[#ffc2cb]">{problem}</p>}
                          <div className="mt-4 flex flex-col gap-2 sm:mt-5 sm:flex-row sm:justify-center">
                            <button onClick={startAll} className="inline-flex items-center justify-center gap-2 rounded-xl bg-lamp px-5 py-2.5 font-semibold text-night transition hover:bg-[#ffc56b]"><Camera size={18} /> {problem ? 'Try again' : 'Start camera'}</button>
                            <button onClick={() => setOverlay(false)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-line px-5 py-2.5 font-medium hover:bg-raised"><MousePointer2 size={18} /> Use mouse</button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                  {note && <p role="alert" className="mt-3 text-sm text-[#ffc2cb]">{note}</p>}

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
                      <button onClick={undo} disabled={!canUndo} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-raised disabled:opacity-40 disabled:hover:bg-transparent" title="Undo (Ctrl+Z)"><Undo2 size={17} /> Undo</button>
                      <button onClick={clear} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-raised"><Trash2 size={17} /> Clear</button>
                      <button onClick={save} className="inline-flex items-center gap-2 rounded-lg bg-raised px-3 py-2 text-sm ring-1 ring-line hover:bg-line/60"><Download size={17} /> Save PNG</button>
                    </div>
                  </div>
                </div>

                <aside className="space-y-4" aria-label="Status and settings">
                  <Panel>
                    <p className="text-sm text-mute">Current gesture</p>
                    <p className="mt-1 font-display text-3xl font-bold" aria-live="polite">{live ? (stats.hand ? info.title : 'No hand in view') : 'Camera off'}</p>
                    <p className="mt-1 text-sm text-mute">{live ? info.hint : 'Start the camera to use gestures.'}</p>
                    <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
                      {[
                        ['Round trip', live ? `${stats.ms} ms` : '-'],
                        ['Server speed', live ? `${stats.fps} pictures/s` : '-'],
                        ['Brightness', live && stats.brightness != null ? Math.round(stats.brightness) : '-'],
                        ['Boost', live ? (stats.boosted ? 'On' : 'Off') : '-'],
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
                        <p className="mb-2 text-sm text-mute">Low-light boost (done by OpenCV on the server)</p>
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
                        const on = stats.gesture === g && stats.hand && live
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
                <p className="mt-2 text-mute">Measure how well hand tracking copes with a dim room on your own camera, and find out whether the boost helps. The Python server does the measuring. It takes about a minute. (To draw with gestures, use the Draw tab.)</p>
              </div>
              <LowLightLab videoRef={videoRef} cam={cam} startAll={startAll} active={tab === 'lab'} onApply={applyBoost} />
            </div>
          </>
        )}
      </main>
    </div>
  )
}
