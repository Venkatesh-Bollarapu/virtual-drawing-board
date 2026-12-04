export default function Logo({ className = '' }) {
  return (
    <span className={`inline-flex items-center gap-2.5 font-display text-xl font-bold tracking-tight ${className}`}>
      <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="9" fill="#16212c" />
        <path d="M6 21c3-9 6-12 8-9s-2 10 2 9 5-8 10-8" fill="none" stroke="#ffb547" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="26" cy="13" r="2.4" fill="#5be3e6" />
      </svg>
      Airink
    </span>
  )
}
