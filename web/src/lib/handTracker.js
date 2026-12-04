// MediaPipe Hands (JavaScript). The model and WASM files are served from this site (see scripts/copy-mediapipe.mjs),
// so camera frames are processed on the visitor's device and never uploaded.

const BASE = () => new URL('mediapipe/hands/', document.baseURI).href

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (window.Hands) return resolve()
    const s = document.createElement('script')
    s.src = src
    s.crossOrigin = 'anonymous'
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('Could not load the hand-tracking engine. Check your connection and reload.'))
    document.head.appendChild(s)
  })
}

let shared = null

/** Creates (once) the hand tracker. `detect(image)` resolves with 21 normalised landmarks or null. */
export function getTracker() {
  if (window.__AIRINK_TEST_TRACKER__) return Promise.resolve(window.__AIRINK_TEST_TRACKER__) // test hook for automated browser tests
  if (shared) return shared
  shared = (async () => {
    await loadScript(BASE() + 'hands.js')
    const hands = new window.Hands({ locateFile: (file) => BASE() + file })
    hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
      selfieMode: false,
    })
    let latest = null
    hands.onResults((r) => { latest = r })
    await hands.initialize()
    return {
      /** image: canvas / video / ImageBitmap. reset=true forgets the previous frame (use for unrelated still images). */
      async detect(image, { reset = false } = {}) {
        if (reset) hands.reset()
        latest = null
        await hands.send({ image })
        return latest?.multiHandLandmarks?.[0] ?? null
      },
    }
  })().catch((e) => {
    shared = null
    throw e
  })
  return shared
}
