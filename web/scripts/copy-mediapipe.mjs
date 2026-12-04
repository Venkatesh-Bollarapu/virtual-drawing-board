// Copies the MediaPipe Hands runtime (JS + WASM + model files) from node_modules into public/,
// so the site serves everything itself: no CDN, works offline once loaded, nothing to configure.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'node_modules', '@mediapipe', 'hands')
const dest = join(root, 'public', 'mediapipe', 'hands')

if (!existsSync(src)) {
  console.warn('[copy-mediapipe] @mediapipe/hands is not installed yet - skipping')
  process.exit(0)
}
rmSync(dest, { recursive: true, force: true })
mkdirSync(dest, { recursive: true })
// the full-complexity model is used by the app; the lite model is not needed
const skip = new Set(['README.md', 'package.json', 'index.d.ts', 'hand_landmark_lite.tflite'])
cpSync(src, dest, { recursive: true, filter: (p) => !skip.has(p.split('/').pop()) })
console.log('[copy-mediapipe] copied to public/mediapipe/hands')
