import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { ApiRequestError } from '../lib/api';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

export function Glass({ className, ...p }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx('glass', className)} {...p} />;
}

type Variant = 'primary' | 'ghost' | 'danger';
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }>(
  ({ className, variant = 'primary', busy, disabled, children, ...p }, ref) => (
    <button
      ref={ref}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition',
        'disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'primary' && 'bg-accent text-white shadow-[0_8px_24px_-12px_rgb(var(--accent))] hover:brightness-110',
        variant === 'ghost' && 'border border-line/20 text-ink hover:bg-surface/10',
        variant === 'danger' && 'border border-bad/40 text-bad hover:bg-bad/10',
        className,
      )}
      {...p}
    >
      {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
      {children}
    </button>
  ),
);
Button.displayName = 'Button';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string }>(
  ({ label, error, hint, id, className, ...p }, ref) => {
    const inputId = id ?? `f-${p.name}`;
    const describedBy = error ? `${inputId}-err` : hint ? `${inputId}-hint` : undefined;
    return (
      <div className={className}>
        <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium text-ink">
          {label}
        </label>
        <input
          ref={ref}
          id={inputId}
          aria-invalid={!!error || undefined}
          aria-describedby={describedBy}
          className={cx(
            'min-h-[44px] w-full rounded-xl border bg-surface/5 px-3.5 text-[0.95rem] text-ink placeholder:text-muted/70',
            'border-line/20 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30',
            error && 'border-bad/60',
          )}
          {...p}
        />
        {error ? (
          <p id={`${inputId}-err`} className="mt-1.5 text-sm text-bad">
            {error}
          </p>
        ) : hint ? (
          <p id={`${inputId}-hint`} className="mt-1.5 text-sm text-muted">
            {hint}
          </p>
        ) : null}
      </div>
    );
  },
);
Input.displayName = 'Input';

type Tone = 'ok' | 'warn' | 'bad' | 'neutral' | 'accent';
const toneClass: Record<Tone, string> = {
  ok: 'bg-ok/15 text-ok border-ok/30',
  warn: 'bg-warn/15 text-warn border-warn/30',
  bad: 'bg-bad/15 text-bad border-bad/30',
  neutral: 'bg-surface/10 text-muted border-line/20',
  accent: 'bg-accent/15 text-accent border-accent/30',
};

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium', toneClass[tone], className)}>
      {children}
    </span>
  );
}

export function StatusDot({ tone, pulse, label }: { tone: Tone; pulse?: boolean; label: string }) {
  const color = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', neutral: 'bg-muted', accent: 'bg-accent' }[tone];
  return (
    <span className="relative inline-flex h-2.5 w-2.5" role="img" aria-label={label}>
      {pulse && <span className={cx('absolute inline-flex h-full w-full animate-ping rounded-full opacity-50', color)} />}
      <span className={cx('relative inline-flex h-2.5 w-2.5 rounded-full', color)} />
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-xl bg-surface/10', className)} aria-hidden />;
}

export function LoadingState({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="grid gap-4">
      <span className="sr-only">{label}…</span>
      <Skeleton className="h-40" />
      <div className="grid gap-4 md:grid-cols-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const offline = error instanceof ApiRequestError && error.code === 'network';
  const message = error instanceof Error ? error.message : 'Something went wrong.';
  return (
    <Glass role="alert" className="flex flex-col items-start gap-3 p-6">
      <p className="eyebrow">{offline ? 'Offline' : 'Error'}</p>
      <p className="text-ink">{offline ? 'You appear to be offline, or Home Link cannot be reached.' : message}</p>
      {onRetry && (
        <Button variant="ghost" onClick={onRetry}>
          Try again
        </Button>
      )}
    </Glass>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <Glass className="flex flex-col items-start gap-3 p-8">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children && <div className="max-w-prose text-muted">{children}</div>}
      {action}
    </Glass>
  );
}

export function PageHeader({ eyebrow, title, actions }: { eyebrow?: string; title: string; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <p className="eyebrow mb-1">{eyebrow}</p>}
        <h1 className="text-2xl font-semibold tracking-tight md:text-[1.75rem]">{title}</h1>
      </div>
      {actions}
    </header>
  );
}

export function DevDataBanner() {
  return (
    <div role="note" className="mb-6 flex items-start gap-3 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm">
      <span aria-hidden className="mt-0.5 font-mono text-warn">DEV</span>
      <p>
        <strong className="font-semibold">Development gateway connected.</strong> Device inventory from it is
        <strong className="font-semibold"> simulated</strong>. Internet latency, loss and DNS results are real measurements from the
        machine running the development agent, not from a router.
      </p>
    </div>
  );
}
