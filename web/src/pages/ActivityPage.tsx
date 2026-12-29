import { useParams } from 'react-router-dom';
import { Badge, EmptyState, ErrorState, Glass, LoadMore, LoadingState, PageHeader } from '../components/ui';
import { dateTime } from '../lib/format';
import { useAudit, useHouseholds } from '../lib/queries';

const ACTION_LABELS: Record<string, string> = {
  'household.create': 'Created the household',
  'household.update': 'Changed household settings',
  'household.transfer_ownership': 'Transferred ownership',
  'household.delete': 'Deleted the household',
  'invitation.create': 'Created an invitation',
  'invitation.accept': 'Joined with an invitation',
  'invitation.revoke': 'Withdrew an invitation',
  'member.role_change': 'Changed a member’s role',
  'member.remove': 'Removed a member',
  'member.leave': 'Left the household',
  'gateway.rename': 'Renamed a gateway',
  'gateway.key_rotated': 'Gateway security key renewed',
  'gateway.offline_detected': 'Gateway stopped reporting',
  'command.queue': 'Requested a gateway action',
  'command.cancel': 'Cancelled a gateway action',
  'command.delivered': 'Gateway received an action',
  'command.result': 'Gateway finished an action',
  'device.remove': 'Removed a device from the list',
  'gateway.enrollment.create': 'Generated a gateway pairing code',
  'gateway.enroll': 'Gateway paired',
  'gateway.revoke': 'Removed a gateway',
  'device.discovered': 'New devices discovered',
  'device.update': 'Updated a device',
  'permission.denied': 'Action blocked by permissions',
};

export function ActivityPage() {
  const { householdId = '' } = useParams();
  const household = useHouseholds().data?.find((h) => h.id === householdId);
  const canRead = household?.permissions.includes('audit.read');
  const audit = useAudit(householdId, !!canRead);

  if (household && !canRead) {
    return (
      <>
        <PageHeader eyebrow={household.name} title="Activity" />
        <EmptyState title="Not available for your role">Only household owners, administrators and network managers can view the activity log.</EmptyState>
      </>
    );
  }
  if (!household || audit.isPending) return <LoadingState label="Loading activity" />;
  if (audit.isLoadingError) return <ErrorState error={audit.error} onRetry={() => void audit.refetch()} />;

  return (
    <>
      <PageHeader eyebrow={household.name} title="Activity" />
      <Glass className="p-2 md:p-4">
        <ol className="divide-y divide-line/10">
          {audit.data.items.map((e) => (
            <li key={e.id} className="grid gap-1 px-3 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
              <div>
                <p className="font-medium">{ACTION_LABELS[e.action] ?? e.action}</p>
                <p className="text-sm text-muted">
                  {e.actorType === 'gateway' ? 'Gateway' : 'By'} {e.actorLabel}
                  {typeof e.metadata.count === 'number' && ` · ${e.metadata.count} device(s)`}
                </p>
              </div>
              <div className="flex items-center gap-3 text-sm text-muted">
                {e.outcome !== 'success' && <Badge tone={e.outcome === 'denied' ? 'warn' : 'bad'}>{e.outcome}</Badge>}
                <time dateTime={e.at}>{dateTime(e.at)}</time>
              </div>
            </li>
          ))}
        </ol>
        <LoadMore list={audit} />
      </Glass>
    </>
  );
}
