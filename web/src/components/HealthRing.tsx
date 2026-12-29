import type { OverviewDto } from '@homelink/contracts';

const toneFor = (s: OverviewDto['health']['status']) =>
  s === 'healthy' ? 'rgb(var(--ok))' : s === 'degraded' ? 'rgb(var(--warn))' : s === 'down' ? 'rgb(var(--bad))' : 'rgb(var(--muted))';

const LABEL: Record<OverviewDto['health']['status'], string> = {
  healthy: 'Healthy',
  degraded: 'Degraded',
  down: 'Internet down',
  unknown: 'Unknown',
};

/** Radial health score. The number is always accompanied by its text status. */
export function HealthRing({ health }: { health: OverviewDto['health'] }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const pct = health.score ?? 0;
  const color = toneFor(health.status);
  return (
    <figure className="relative h-40 w-40 shrink-0" aria-label={`Network health ${health.score ?? 'unknown'}${health.score != null ? ' out of 100' : ''}, ${LABEL[health.status]}`}>
      <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90 overflow-visible" aria-hidden>
        <circle cx="64" cy="64" r={r} fill="none" stroke="rgb(var(--line) / 0.12)" strokeWidth="10" />
        <circle
          cx="64"
          cy="64"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          style={{ transition: 'stroke-dashoffset 900ms cubic-bezier(.2,.7,.2,1)', filter: `drop-shadow(0 0 10px ${color})` }}
        />
      </svg>
      <figcaption className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="num text-4xl font-semibold tracking-tight">{health.score ?? '—'}</span>
        <span className="text-xs font-medium" style={{ color }}>
          {LABEL[health.status]}
        </span>
      </figcaption>
    </figure>
  );
}
