// Helpers for showing the low-light lab results. The measuring itself is done by the Python server (board_server.py,
// POST /api/lab), on the visitor's own frames - nothing here is a canned number.

export const MIN_RELIABLE_FRAMES = 12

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
