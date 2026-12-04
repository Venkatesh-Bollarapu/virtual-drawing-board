export function Segmented({ label, value, onChange, options }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-xl border border-line bg-night p-1">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-lg px-2 py-1.5 text-sm font-medium transition ${value === o.value ? 'bg-raised text-chalk shadow-sm ring-1 ring-line' : 'text-mute hover:text-chalk'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Switch({ label, checked, onChange }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
      <span>{label}</span>
      <button
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 rounded-full transition ${checked ? 'bg-lamp' : 'bg-line'}`}
      >
        <span className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-night transition-transform ${checked ? 'translate-x-5' : ''}`} style={checked ? undefined : { background: '#8a9bb0' }} />
      </button>
    </label>
  )
}

export function Panel({ title, children, className = '' }) {
  return (
    <section className={`rounded-2xl border border-line bg-panel p-5 ${className}`}>
      {title && <h2 className="mb-4 font-display text-base font-semibold">{title}</h2>}
      {children}
    </section>
  )
}
