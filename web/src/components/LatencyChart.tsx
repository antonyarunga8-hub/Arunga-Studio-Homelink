import { useId, useMemo, useState } from 'react';
import type { TelemetryPointDto } from '@homelink/contracts';

/**
 * Latency trend with packet-loss markers. Points where the internet was
 * unreachable, and periods without any report, are drawn as gaps rather than
 * interpolated. A visually hidden
 * table carries the same data for screen readers.
 */
export function LatencyChart({ points }: { points: TelemetryPointDto[] }) {
  const gradId = useId();
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 180;
  const PAD = { l: 36, r: 8, t: 10, b: 22 };

  const model = useMemo(() => {
    if (points.length === 0) return null;
    const t0 = new Date(points[0]!.observedAt).getTime();
    const t1 = Math.max(new Date(points[points.length - 1]!.observedAt).getTime(), t0 + 60_000);
    const maxLat = Math.max(50, ...points.map((p) => p.medianLatencyMs ?? 0));
    const yMax = Math.ceil(maxLat / 25) * 25;
    const x = (iso: string) => PAD.l + ((new Date(iso).getTime() - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
    const y = (v: number) => PAD.t + (1 - v / yMax) * (H - PAD.t - PAD.b);
    const segments: string[] = [];
    let cur = '';
    // Three times the usual spacing without a report (at least 5 minutes) is a gap.
    const times = points.map((p) => new Date(p.observedAt).getTime());
    const spacing = times.slice(1).map((t, i) => t - times[i]!).sort((a, b) => a - b);
    const gapMs = Math.max(5 * 60_000, 3 * (spacing[Math.floor(spacing.length / 2)] ?? 0));
    for (const [i, p] of points.entries()) {
      if (cur && times[i]! - times[i - 1]! > gapMs) {
        segments.push(cur);
        cur = '';
      }
      if (p.internetReachable && p.medianLatencyMs != null) {
        cur += `${cur ? 'L' : 'M'}${x(p.observedAt).toFixed(1)},${y(p.medianLatencyMs).toFixed(1)}`;
      } else if (cur) {
        segments.push(cur);
        cur = '';
      }
    }
    if (cur) segments.push(cur);
    return { x, y, yMax, segments, t0, t1 };
  }, [points]);

  if (!model) return <p className="text-sm text-muted">No measurements in this period yet.</p>;
  const ticks = [0, model.yMax / 2, model.yMax];
  const multiDay = model.t1 - model.t0 > 24 * 3600_000;
  const fmtTime = (t: number) =>
    new Date(t).toLocaleString(undefined, { ...(multiDay ? { day: 'numeric', month: 'short' } : {}), hour: '2-digit', minute: '2-digit' });
  const hovered = hover != null ? points[hover] : null;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-44 w-full overflow-visible"
        role="img"
        aria-label={`Median internet latency over the last ${points.length} measurements`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - rect.left) / rect.width) * W;
          let best = 0;
          let bestD = Infinity;
          points.forEach((p, i) => {
            const d = Math.abs(model.x(p.observedAt) - px);
            if (d < bestD) {
              bestD = d;
              best = i;
            }
          });
          setHover(best);
        }}
      >
        <defs>
          <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="rgb(var(--accent))" stopOpacity="0.35" />
            <stop offset="1" stopColor="rgb(var(--accent))" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={model.y(t)} y2={model.y(t)} stroke="rgb(var(--line) / 0.10)" />
            <text x={PAD.l - 6} y={model.y(t) + 4} textAnchor="end" className="fill-muted text-[10px]">
              {t}
            </text>
          </g>
        ))}
        <text x={PAD.l} y={H - 4} className="fill-muted text-[10px]">
          {fmtTime(model.t0)}
        </text>
        <text x={W - PAD.r} y={H - 4} textAnchor="end" className="fill-muted text-[10px]">
          {fmtTime(model.t1)}
        </text>
        {model.segments.map((d, i) => (
          <g key={i}>
            <path d={`${d}V${H - PAD.b}H${d.match(/M([\d.]+)/)![1]}Z`} fill={`url(#${gradId})`} />
            <path d={d} fill="none" stroke="rgb(var(--accent))" strokeWidth="2" strokeLinejoin="round" />
            {!d.includes('L') && (
              // A single measurement between gaps has no line, so mark it.
              <circle cx={d.slice(1).split(',')[0]} cy={d.split(',')[1]} r="2.5" fill="rgb(var(--accent))" />
            )}
          </g>
        ))}
        {points.map((p, i) =>
          p.packetLossPct > 0 ? (
            <circle key={i} cx={model.x(p.observedAt)} cy={H - PAD.b} r="3" fill={p.internetReachable ? 'rgb(var(--warn))' : 'rgb(var(--bad))'} />
          ) : null,
        )}
        {hovered && hovered.medianLatencyMs != null && (
          <circle cx={model.x(hovered.observedAt)} cy={model.y(hovered.medianLatencyMs)} r="4.5" fill="rgb(var(--accent))" stroke="rgb(var(--bg))" strokeWidth="2" />
        )}
      </svg>
      {hovered && (
        <div className="glass pointer-events-none absolute right-2 top-0 px-3 py-2 text-xs" aria-hidden>
          <div className="text-muted">{fmtTime(new Date(hovered.observedAt).getTime())}</div>
          <div className="num font-semibold">
            {hovered.internetReachable ? `${Math.round(hovered.medianLatencyMs ?? 0)} ms` : 'Unreachable'} · {Math.round(hovered.packetLossPct)}% loss
          </div>
        </div>
      )}
      <table className="sr-only">
        <caption>Internet measurements</caption>
        <thead>
          <tr>
            <th>Time</th>
            <th>Median latency (ms)</th>
            <th>Probe loss (%)</th>
          </tr>
        </thead>
        <tbody>
          {points.slice(-30).map((p) => (
            <tr key={p.observedAt}>
              <td>{fmtTime(new Date(p.observedAt).getTime())}</td>
              <td>{p.internetReachable ? Math.round(p.medianLatencyMs ?? 0) : 'unreachable'}</td>
              <td>{Math.round(p.packetLossPct)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
