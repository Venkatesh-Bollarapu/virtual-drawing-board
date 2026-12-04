// Measures how often a hand is found at different darkness levels, for several boost strategies.
// Everything is measured on the visitor's own frames - nothing here is a canned number.
import { darken, enhance, meanBrightness } from './lowlight.js'

export const LEVELS = [1.0, 0.5, 0.3, 0.15, 0.08]
export const MIN_RELIABLE_FRAMES = 12

export const VARIANTS = [
  { id: 'none', label: 'No boost', apply: (img) => img },
  { id: 'gentle', label: 'Gentle boost', apply: (img) => enhance(img, { method: 'gentle' }) },
  { id: 'full', label: 'Strong boost', apply: (img) => enhance(img, { method: 'full' }) },
]

/**
 * @param frames   array of { data, width, height } captured from the camera
 * @param detect   async (img) => boolean : was a hand found?
 * @param onProgress (done, total) => void
 *
 * Only frames in which a hand is found at full brightness are counted, so the result answers
 * "of the frames where a hand was visible, how many still work when the room gets darker?".
 */
export async function runBenchmark(frames, detect, { levels = LEVELS, variants = VARIANTS, onProgress = () => {}, noise = 4 } = {}) {
  const usable = []
  for (const f of frames) if (await detect(f)) usable.push(f)
  const total = usable.length * levels.length * variants.length
  let done = 0
  const rows = []
  for (const level of levels) {
    const hits = Object.fromEntries(variants.map((v) => [v.id, 0]))
    let bright = 0
    for (let i = 0; i < usable.length; i++) {
      const dark = level >= 1 ? usable[i] : darken(usable[i], level, { noise, seed: i + 1 })
      bright += meanBrightness(dark)
      for (const v of variants) {
        if (await detect(v.apply(dark))) hits[v.id]++
        done++
        onProgress(done, total)
      }
    }
    const n = usable.length
    rows.push({
      level,
      brightness: n ? bright / n : 0,
      n,
      rates: Object.fromEntries(variants.map((v) => [v.id, n ? hits[v.id] / n : 0])),
    })
  }
  return { rows, variants: variants.map(({ id, label }) => ({ id, label })), framesCaptured: frames.length, framesUsable: usable.length }
}

/**
 * Picks the strategy to use. Looks at the dim levels (30% brightness and darker) and only recommends a boost
 * if it beats "no boost" by at least `margin` on average - otherwise the honest answer is "leave it off".
 */
export function recommend(rows, variants, { margin = 0.1 } = {}) {
  const dim = rows.filter((r) => r.level <= 0.3)
  if (!dim.length) return { id: 'none', score: 0, base: 0 }
  const avg = (id) => dim.reduce((a, r) => a + r.rates[id], 0) / dim.length
  const base = avg('none')
  let best = { id: 'none', score: base }
  for (const v of variants) {
    if (v.id === 'none') continue
    const sc = avg(v.id)
    if (sc >= base + margin && sc > best.score) best = { id: v.id, score: sc }
  }
  return { ...best, base }
}

export function rowsToMarkdown(rows, variants) {
  const pct = (x) => `${Math.round(x * 100)}%`
  const lines = [`| Brightness level | ${variants.map((v) => `Hand found (${v.label.toLowerCase()})`).join(' | ')} |`, `|---|${variants.map(() => '---').join('|')}|`]
  for (const r of rows) lines.push(`| ${Math.round(r.level * 100)}% | ${variants.map((v) => pct(r.rates[v.id])).join(' | ')} |`)
  return lines.join('\n')
}

export function rowsToCsv(rows, variants) {
  const lines = [`brightness_level,mean_gray,frames,${variants.map((v) => `found_${v.id}`).join(',')}`]
  for (const r of rows) lines.push([r.level, r.brightness.toFixed(1), r.n, ...variants.map((v) => r.rates[v.id].toFixed(3))].join(','))
  return lines.join('\n')
}
