import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ALERT_THRESHOLDS,
  NOTIFICATION_SEVERITIES,
  NOTIFICATION_TYPE_IDS,
  NOTIFICATION_TYPES,
  type NotificationPreferences,
  type NotificationType,
} from '@homelink/contracts';
import { Badge, Button, EmptyState, ErrorState, InlineError, LoadMore, LoadingState, PageHeader, RefreshProblem, Section, Select, cx } from '../components/ui';
import { dateTime, relativeTime } from '../lib/format';
import { useCurrentHousehold } from '../lib/household';
import { useMarkAllRead, useMarkNotificationRead, useNotificationPrefs, useNotifications, useSaveNotificationPrefs } from '../lib/queries';

const SEVERITY_TONE = { info: 'accent', warning: 'warn', critical: 'bad' } as const;

function Preferences({ householdId }: { householdId: string }) {
  const prefs = useNotificationPrefs(householdId);
  const save = useSaveNotificationPrefs(householdId);
  const [draft, setDraft] = useState<NotificationPreferences | null>(null);
  useEffect(() => {
    if (prefs.data) setDraft(prefs.data);
  }, [prefs.data]);

  if (prefs.isLoadingError) return <InlineError error={prefs.error} />;
  if (!draft) return <p className="text-sm text-muted">Loading preferences…</p>;
  const dirty = JSON.stringify(draft) !== JSON.stringify(prefs.data);
  const toggle = (t: NotificationType) =>
    setDraft({ ...draft, mutedTypes: draft.mutedTypes.includes(t) ? draft.mutedTypes.filter((x) => x !== t) : [...draft.mutedTypes, t] });

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(draft);
      }}
    >
      <Select
        label="Notify me about"
        name="minSeverity"
        value={draft.minSeverity}
        onChange={(e) => setDraft({ ...draft, minSeverity: e.target.value as NotificationPreferences['minSeverity'] })}
        className="max-w-xs"
      >
        {NOTIFICATION_SEVERITIES.map((s) => (
          <option key={s} value={s}>
            {s === 'info' ? 'Everything' : s === 'warning' ? 'Warnings and critical alerts' : 'Critical alerts only'}
          </option>
        ))}
      </Select>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Alert types</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {NOTIFICATION_TYPE_IDS.map((t) => (
            <label key={t} className="flex min-h-[40px] items-center gap-3 rounded-xl px-2 text-sm hover:bg-surface/10">
              <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--accent))]" checked={!draft.mutedTypes.includes(t)} onChange={() => toggle(t)} />
              <span>{NOTIFICATION_TYPES[t].label}</span>
              <Badge tone={SEVERITY_TONE[NOTIFICATION_TYPES[t].severity]} className="ml-auto">
                {NOTIFICATION_TYPES[t].severity}
              </Badge>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="text-xs text-muted">
        Alerts fire when latency stays above {ALERT_THRESHOLDS.latencyDegradedMs} ms, probe loss reaches {ALERT_THRESHOLDS.packetLossHighPct}%, or a
        gateway is silent for {ALERT_THRESHOLDS.gatewayOfflineAfterSec / 60} minutes. The same alert repeats at most every {ALERT_THRESHOLDS.cooldownSec / 60}{' '}
        minutes. Notifications appear in Home Link only; email and phone push delivery are not available yet.
      </p>
      <InlineError error={save.error} />
      {save.isSuccess && !dirty && <p role="status" className="text-sm text-ok">Preferences saved.</p>}
      <div>
        <Button type="submit" disabled={!dirty} busy={save.isPending}>
          Save preferences
        </Button>
      </div>
    </form>
  );
}

export function NotificationsPage() {
  const { householdId, household } = useCurrentHousehold();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const list = useNotifications(householdId, unreadOnly);
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllRead();

  if (list.isPending) return <LoadingState label="Loading notifications" />;
  if (list.isLoadingError) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;

  return (
    <>
      <PageHeader
        eyebrow={household?.name}
        title="Notifications"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" aria-pressed={unreadOnly} onClick={() => setUnreadOnly((v) => !v)}>
              {unreadOnly ? 'Show all' : 'Unread only'}
            </Button>
            {list.data.first.unread > 0 && (
              <Button variant="ghost" busy={markAll.isPending} onClick={() => markAll.mutate(householdId)}>
                Mark all read
              </Button>
            )}
          </div>
        }
      />
      <RefreshProblem query={list} />
      <InlineError error={markRead.error ?? markAll.error} />
      <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
        {list.data.items.length === 0 ? (
          <EmptyState title={unreadOnly ? 'No unread notifications' : 'No notifications yet'}>
            Alerts about outages, slow connections, new devices and gateway changes will appear here.
          </EmptyState>
        ) : (
          <Section>
            <ol className="divide-y divide-line/10">
              {list.data.items.map((n) => (
                <li key={n.id} className={cx('grid gap-1 py-3 sm:grid-cols-[1fr_auto] sm:items-start', !n.readAt && 'font-medium')}>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2">
                      {!n.readAt && <span className="h-2 w-2 rounded-full bg-accent" aria-label="Unread" role="img" />}
                      <span>{n.title}</span>
                      <Badge tone={SEVERITY_TONE[n.severity]}>{n.severity}</Badge>
                    </p>
                    <p className="mt-0.5 text-sm font-normal text-muted">{n.body}</p>
                    {n.link && (
                      <Link to={n.link} className="mt-1 inline-block text-sm font-normal text-accent underline-offset-4 hover:underline">
                        View details
                      </Link>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-sm font-normal text-muted">
                    <time dateTime={n.createdAt} title={dateTime(n.createdAt)}>
                      {relativeTime(n.createdAt)}
                    </time>
                    {!n.readAt && (
                      <button className="rounded-lg px-2 py-1 text-accent hover:bg-surface/10" onClick={() => markRead.mutate(n.id)}>
                        Mark read
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ol>
            <LoadMore list={list} />
          </Section>
        )}
        <Section eyebrow="Preferences" title="Alerts for this household">
          <Preferences householdId={householdId} />
        </Section>
      </div>
    </>
  );
}
