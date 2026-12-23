export function Logo({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden focusable="false">
      <rect width="64" height="64" rx="16" fill="#081426" />
      <rect x="0.5" y="0.5" width="63" height="63" rx="15.5" fill="none" stroke="#A8D5FF" strokeOpacity=".18" />
      <path d="M14 36a18 18 0 0 1 36 0" fill="none" stroke="#287BFA" strokeWidth="5" strokeLinecap="round" />
      <path d="M22 38a10 10 0 0 1 20 0" fill="none" stroke="#A8D5FF" strokeWidth="5" strokeLinecap="round" />
      <circle cx="32" cy="44" r="4.5" fill="#0D9B91" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <Logo />
      <span className="leading-tight">
        <span className="block text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-muted">ArungaStudio</span>
        <span className="block text-[0.95rem] font-semibold tracking-tight">Home Link</span>
      </span>
    </span>
  );
}
