import { useEffect, useState, useCallback } from 'react'
import { Check, Copy, Loader2 } from 'lucide-react'
import { Panel } from './ui.jsx'
import { api, DEFAULT_SERVER, isLocal, serverBase, setServerBase } from '../lib/api.js'

const COMMANDS = `pip install -r requirements.txt
python board_server.py`

/** Follows the Python server: 'connecting' | 'offline' | 'loading' (engine warming up) | 'ready'. */
export function useServer() {
  const [state, setState] = useState({ phase: 'connecting', info: null })
  const check = useCallback(async () => {
    try {
      const info = await api.health()
      setState({ phase: info.ready === false ? 'loading' : 'ready', info })
    } catch { setState({ phase: 'offline', info: null }) }
  }, [])
  useEffect(() => { check(); const id = setInterval(check, 4000); return () => clearInterval(id) }, [check])
  return [state, check]
}

function RunLocally({ onRetry }) {
  const [copied, setCopied] = useState(false)
  const [addr, setAddr] = useState(serverBase() || window.location.origin)
  return (
    <>
      <p className="mt-2 text-[15px] leading-relaxed text-mute">The hand tracking runs in your Python program (OpenCV and MediaPipe). Open a terminal in the project folder and run:</p>
      <pre className="mt-4 overflow-x-auto rounded-lg bg-night p-4 text-sm leading-relaxed text-chalk ring-1 ring-line">{COMMANDS}</pre>
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={() => { navigator.clipboard?.writeText(COMMANDS); setCopied(true); setTimeout(() => setCopied(false), 1500) }} className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm hover:bg-raised">{copied ? <><Check size={16} /> Copied</> : <><Copy size={16} /> Copy commands</>}</button>
        <button onClick={onRetry} className="inline-flex items-center gap-2 rounded-lg bg-lamp px-3.5 py-2 text-sm font-semibold text-night hover:bg-[#ffc56b]">I started it, check again</button>
      </div>
      <p className="mt-4 text-sm text-mute">This page looks for the server at:</p>
      <div className="mt-2 flex gap-2">
        <input value={addr} onChange={(e) => setAddr(e.target.value)} aria-label="Server address" className="w-full rounded-lg border border-line bg-night px-3 py-2 text-sm" />
        <button onClick={() => { setServerBase(addr.trim() === DEFAULT_SERVER ? '' : addr.trim()); onRetry() }} className="rounded-lg border border-line px-3 py-2 text-sm hover:bg-raised">Save</button>
      </div>
    </>
  )
}

/** What to show instead of the studio while the server is not ready. */
export default function ServerGate({ phase, onRetry }) {
  if (phase === 'connecting') {
    return (
      <Panel className="mx-auto max-w-2xl">
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold"><Loader2 className="animate-spin text-lamp" size={22} /> Connecting to the Python server</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-mute">This takes a few seconds. If the server was asleep, the next screen tells you.</p>
      </Panel>
    )
  }
  if (phase === 'loading') {
    return (
      <Panel className="mx-auto max-w-2xl">
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold"><Loader2 className="animate-spin text-lamp" size={22} /> Loading the hand tracker</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-mute">The Python server is awake and is loading OpenCV and MediaPipe. After a sleep this takes up to a minute on the free server. The studio opens by itself when it is ready.</p>
      </Panel>
    )
  }
  if (isLocal()) {
    return (
      <Panel className="mx-auto max-w-2xl">
        <h1 className="font-display text-2xl font-bold">Start the Python server</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-mute">This website is the screen, and it needs the Python server.</p>
        <RunLocally onRetry={onRetry} />
      </Panel>
    )
  }
  return (
    <Panel className="mx-auto max-w-2xl">
      <h1 className="flex items-center gap-2 font-display text-2xl font-bold"><Loader2 className="animate-spin text-lamp" size={22} /> Waking up the Python server</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-mute">The server runs online, and free hosting puts it to sleep when nobody is using it. Waking it takes about a minute. This page keeps checking by itself, so you can just wait here.</p>
      <div className="mt-3"><button onClick={onRetry} className="rounded-lg border border-line px-3 py-2 text-sm hover:bg-raised">Check now</button></div>
      <details className="mt-5 border-t border-line pt-4 text-sm">
        <summary className="cursor-pointer font-medium text-chalk">Still nothing? Run it on your own computer instead</summary>
        <RunLocally onRetry={onRetry} />
      </details>
    </Panel>
  )
}
