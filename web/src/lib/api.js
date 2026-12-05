// The website is only the screen: every hand is found, every gesture read and every line drawn by the Python
// server (board_server.py). This file is the only place that talks to it.
const KEY = 'rollcall:board-server'

/** Server address baked in when the site is built (GitHub variable SERVER_URL). Empty text = the page and the server share one address. */
const BUILT_IN = import.meta.env.VITE_SERVER_URL
export const DEFAULT_SERVER = BUILT_IN === undefined ? 'http://localhost:8000' : BUILT_IN.replace(/\/+$/, '')

/** Where the Python server is: the address saved in this browser, else the built-in one (or the same address when the server serves this page). */
export const serverBase = () => {
  try { const v = localStorage.getItem(KEY); if (v) return v.replace(/\/+$/, '') } catch { /* ignore */ }
  if (window.location.port === '8000' || /\.(onrender\.com|hf\.space)$/.test(window.location.hostname)) return ''
  return DEFAULT_SERVER
}
export const setServerBase = (v) => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY) } catch { /* ignore */ } }
export const isLocal = () => /^(https?:\/\/)?(localhost|127\.0\.0\.1)(:|\/|$)/.test(serverBase() || window.location.origin)

/** A random name for this visitor's private board (kept for the tab, so a refresh keeps the drawing). */
export const clientId = () => {
  try {
    let v = sessionStorage.getItem('airink:client')
    if (!v) { v = Math.random().toString(36).slice(2, 12); sessionStorage.setItem('airink:client', v) }
    return v
  } catch { return Math.random().toString(36).slice(2, 12) }
}

async function call(path, opts = {}, timeoutMs = 0) {
  let r
  try {
    r = await fetch(serverBase() + path, { ...opts, signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined })
  } catch { throw new Error(isLocal() ? 'The Python server cannot be reached. Start it with:  python board_server.py' : 'The Python server cannot be reached. It may be waking up; wait a minute and try again.') }
  if (!r.ok) {
    let msg = ''
    try { msg = (await r.json()).detail } catch { /* not json */ }
    const err = new Error(typeof msg === 'string' && msg ? msg : `The server answered with an error (${r.status}).`)
    err.status = r.status
    throw err
  }
  return r
}
const json = async (path, opts, timeoutMs) => (await call(path, opts, timeoutMs)).json()
const form = (fields) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) {
    if (v == null) continue
    if (v instanceof Blob) f.append(k, v, `${k}.jpg`); else f.append(k, String(v))
  }
  return f
}
export const canvasBlob = (canvas, q = 0.65) => new Promise((res) => canvas.toBlob(res, 'image/jpeg', q))

export const api = {
  health: () => json('/api/health', {}, 8000),
  frame: (blob, fields) => json('/api/frame', { method: 'POST', body: form({ image: blob, ...fields }) }),
  detect: (blob) => json('/api/detect', { method: 'POST', body: form({ image: blob }) }),
  board: (client, ver = '') => json(`/api/board?client=${encodeURIComponent(client)}&ver=${encodeURIComponent(ver)}`),
  tool: (client, fields) => json('/api/tool', { method: 'POST', body: form({ client, ...fields }) }),
  pen: (client, points, flags, ver = '') => json('/api/pen', { method: 'POST', body: form({ client, points: JSON.stringify(points), start: !!flags.start, end: !!flags.end, ver }) }),
  undo: (client, ver = '') => json('/api/undo', { method: 'POST', body: form({ client, ver }) }),
  clear: (client, ver = '') => json('/api/clear', { method: 'POST', body: form({ client, ver }) }),
  save: async (client) => (await call(`/api/save?client=${encodeURIComponent(client)}`)).blob(),
  lab: (blobs, fields = {}) => {
    const f = form(fields)
    blobs.forEach((b, i) => f.append('frames', b, `frame${i}.jpg`))
    return json('/api/lab', { method: 'POST', body: f })
  },
}
