// Low-light boost for the browser. Works on RGBA pixel arrays ({ data, width, height }).
//   1. light blur  - only when very dark: webcam noise would otherwise be amplified together with the picture
//   2. gamma       - lifts the average brightness towards a target
//   3. contrast stretch - spreads the histogram so edges (fingers) stand out again (the 'full' method only;
//      the 'gentle' method stops after step 2, because stretching a noisy dark frame can make detection worse)
// This is the web counterpart of lowlight.py (which uses OpenCV's CLAHE for step 3).

export const DENOISE_BELOW = 70
export const AUTO_BELOW = 90
export const TARGET = 110

/** Average grey level 0..255 (sampled, so it is cheap enough to run on every frame). */
export function meanBrightness(img, step = 4) {
  const d = img.data
  let sum = 0
  let n = 0
  for (let i = 0; i < d.length; i += 4 * step) {
    sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    n++
  }
  return n ? sum / n : 0
}

export const isDark = (img, threshold = AUTO_BELOW) => meanBrightness(img) < threshold

export function boxBlur3(src, width, height) {
  const out = new Uint8ClampedArray(src.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const y0 = Math.max(0, y - 1), y1 = Math.min(height - 1, y + 1)
      const x0 = Math.max(0, x - 1), x1 = Math.min(width - 1, x + 1)
      const cnt = (y1 - y0 + 1) * (x1 - x0 + 1)
      let r = 0, g = 0, b = 0
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          const i = (yy * width + xx) * 4
          r += src[i]; g += src[i + 1]; b += src[i + 2]
        }
      }
      const o = (y * width + x) * 4
      out[o] = r / cnt; out[o + 1] = g / cnt; out[o + 2] = b / cnt; out[o + 3] = 255
    }
  }
  return out
}

/** gamma < 1 brightens. Chosen so the current mean maps to `target`. */
export function gammaFor(mean, target = TARGET) {
  if (mean >= target) return 1
  const m = Math.max(mean, 1)
  const g = Math.log(target / 255) / Math.log(m / 255)
  return Math.min(1, Math.max(0.3, g))
}

/** Brightens a frame. Returns a new { data, width, height, gamma, denoised }; the input is not modified. */
export function enhance(img, { target = TARGET, method = 'full' } = {}) {
  const { width, height } = img
  const mean = Math.max(meanBrightness(img), 1)
  const denoised = mean < DENOISE_BELOW
  const data = denoised ? boxBlur3(img.data, width, height) : new Uint8ClampedArray(img.data)

  const gamma = method === 'gentle' ? Math.max(gammaFor(mean, target), 0.5) : gammaFor(mean, target)
  const lut = new Uint8ClampedArray(256)
  for (let i = 0; i < 256; i++) lut[i] = 255 * Math.pow(i / 255, gamma)

  const hist = new Uint32Array(256)
  let total = 0
  for (let i = 0; i < data.length; i += 4) {
    data[i] = lut[data[i]]; data[i + 1] = lut[data[i + 1]]; data[i + 2] = lut[data[i + 2]]
    hist[Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])]++
    total++
  }
  if (method === 'gentle') return { data, width, height, gamma, denoised } // gamma (and light blur) only
  // 1st..99th percentile stretch
  let lo = 0, hi = 255, acc = 0
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * 0.01) { lo = v; break } }
  acc = 0
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= total * 0.01) { hi = v; break } }
  if (hi - lo > 20) {
    const scale = 255 / (hi - lo)
    for (let i = 0; i < data.length; i += 4) {
      data[i] = (data[i] - lo) * scale; data[i + 1] = (data[i + 1] - lo) * scale; data[i + 2] = (data[i + 2] - lo) * scale
    }
  }
  return { data, width, height, gamma, denoised }
}

/** mode: 'auto' (only when dark) | 'on' | 'off'. method: 'gentle' (blur + gamma) | 'full' (adds contrast stretch). */
export function autoEnhance(img, mode = 'auto', threshold = AUTO_BELOW, method = 'full') {
  if (mode === 'off') return { img, boosted: false }
  if (mode === 'on' || isDark(img, threshold)) return { img: enhance(img, { method }), boosted: true }
  return { img, boosted: false }
}

// ---- simulating a dim room (used by the lab and the landing-page illustration) ------------------------------

export function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const gauss = (rng) => Math.sqrt(-2 * Math.log(rng() + 1e-12)) * Math.cos(2 * Math.PI * rng())

/** Scale brightness by `factor` and add sensor-like noise. Returns a new image. */
export function darken(img, factor, { noise = 4, seed = 0 } = {}) {
  const src = img.data
  const out = new Uint8ClampedArray(src.length)
  const rng = mulberry32(seed)
  const addNoise = noise > 0 && factor < 1
  for (let i = 0; i < src.length; i += 4) {
    for (let c = 0; c < 3; c++) out[i + c] = src[i + c] * factor + (addNoise ? gauss(rng) * noise : 0)
    out[i + 3] = 255
  }
  return { data: out, width: img.width, height: img.height }
}
