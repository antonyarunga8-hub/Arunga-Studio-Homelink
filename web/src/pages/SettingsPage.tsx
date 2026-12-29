import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ROLE_LABELS } from '@homelink/contracts';
import { Button, ButtonLink, Dialog, InlineError, Input, LoadingState, PageHeader, Section, Select } from '../components/ui';
import { LeaveHousehold } from '../components/LeaveHousehold';
import { useCurrentHousehold } from '../lib/household';
import { useDeleteHousehold, useMembers, useTransferOwnership, useUpdateHousehold } from '../lib/queries';

const TIMEZONES = ['Africa/Nairobi', 'Africa/Kampala', 'Africa/Dar_es_Salaam', 'Africa/Kigali', 'Africa/Lagos', 'Africa/Johannesburg', 'Europe/London', 'UTC'];

/** Household settings. Account settings live on the Account page. */
export function SettingsPage() {
  const { householdId, household, can } = useCurrentHousehold();
  const navigate = useNavigate();
  const update = useUpdateHousehold(householdId);
  const del = useDeleteHousehold(householdId);
  const transfer = useTransferOwnership(householdId);
  const members = useMembers(householdId, can('household.transfer'));
  const [name, setName] = useState<string | null>(null);
  const [tz, setTz] = useState<string | null>(null);
  const [dialog, setDialogState] = useState<'delete' | 'transfer' | null>(null);
  const [confirmName, setConfirmName] = useState('');
  const [newOwner, setNewOwner] = useState('');
  /** Every dialog starts empty: a name typed for one must not pre-confirm another. */
  const setDialog = (next: 'delete' | 'transfer' | null) => {
    setConfirmName('');
    setNewOwner('');
    setDialogState(next);
  };

  if (!household) return <LoadingState label="Loading settings" />;
  const currentName = name ?? household.name;
  const currentTz = tz ?? household.timezone;
  const canEdit = can('household.update');
  const others = (members.data ?? []).filter((m) => !m.isYou);
  const timezones = TIMEZONES.includes(household.timezone) ? TIMEZONES : [household.timezone, ...TIMEZONES];

  return (
    <>
      <PageHeader eyebrow={household.name} title="Household settings" actions={<ButtonLink to="../account" relative="path" variant="ghost">Account & security</ButtonLink>} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section eyebrow="Household" title="Details">
          {canEdit ? (
            <form
              className="grid max-w-md gap-4"
              onSubmit={async (e) => {
                e.preventDefault();
                await update.mutateAsync({
                  ...(currentName.trim() !== household.name ? { name: currentName.trim() } : {}),
                  ...(currentTz !== household.timezone ? { timezone: currentTz } : {}),
                });
                setName(null);
                setTz(null);
              }}
            >
              <Input label="Household name" name="householdName" value={currentName} maxLength={80} onChange={(e) => setName(e.target.value)} />
              <Select label="Time zone" name="timezone" value={currentTz} onChange={(e) => setTz(e.target.value)} hint="Saved with the household. Times are shown in the time zone of the device you are using.">
                {timezones.map((t) => (
                  <option key={t} value={t}>
                    {t.replace(/_/g, ' ')}
                  </option>
                ))}
              </Select>
              <InlineError error={update.error} />
              <div>
                <Button type="submit" busy={update.isPending} disabled={!currentName.trim() || (currentName.trim() === household.name && currentTz === household.timezone)}>
                  Save changes
                </Button>
              </div>
            </form>
          ) : (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted">Name</dt>
              <dd>{household.name}</dd>
              <dt className="text-muted">Time zone</dt>
              <dd>{household.timezone}</dd>
              <dt className="text-muted">Your role</dt>
              <dd>{ROLE_LABELS[household.role]}</dd>
            </dl>
          )}
          {household.role !== 'owner' && (
            <div className="mt-5 border-t border-line/10 pt-4">
              <LeaveHousehold household={household} />
            </div>
          )}
        </Section>

        {(can('household.transfer') || can('household.delete')) && (
          <Section eyebrow="Ownership" title="Transfer or delete" className="border-bad/20">
            <div className="grid gap-5 text-sm">
              {can('household.transfer') && (
                <div>
                  <p className="text-muted">Make another member the owner. You become an administrator.</p>
                  <Button className="mt-3" variant="ghost" disabled={others.length === 0} onClick={() => setDialog('transfer')}>
                    Transfer ownership
                  </Button>
                  {others.length === 0 && <p className="mt-2 text-xs text-muted">Invite someone first; ownership can only go to an existing member.</p>}
                </div>
              )}
              {can('household.delete') && (
                <div className="border-t border-line/10 pt-5">
                  <p className="text-muted">
                    Deletes the household for everyone: gateways are revoked and devices, telemetry, incidents and notifications are removed.
                    Audit records are kept for security.
                  </p>
                  <Button className="mt-3" variant="danger" onClick={() => setDialog('delete')}>
                    Delete household
                  </Button>
                </div>
              )}
            </div>
          </Section>
        )}
      </div>

      {dialog === 'delete' && (
        <Dialog
          title={`Delete “${household.name}”?`}
          onClose={() => setDialog(null)}
          actions={
            <>
              <Button variant="ghost" onClick={() => setDialog(null)} autoFocus>
                Cancel
              </Button>
              <Button
                variant="danger"
                busy={del.isPending}
                disabled={confirmName !== household.name}
                onClick={async () => {
                  await del.mutateAsync(confirmName);
                  navigate('/', { replace: true });
                }}
              >
                Delete household
              </Button>
            </>
          }
        >
          <p>This cannot be undone. Type the household name to confirm.</p>
          <div className="mt-4 text-ink">
            <Input label="Household name" name="confirmDelete" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />
            <InlineError error={del.error} />
          </div>
        </Dialog>
      )}
      {dialog === 'transfer' && (
        <Dialog
          title="Transfer ownership"
          onClose={() => setDialog(null)}
          actions={
            <>
              <Button variant="ghost" onClick={() => setDialog(null)} autoFocus>
                Cancel
              </Button>
              <Button
                variant="danger"
                busy={transfer.isPending}
                disabled={!newOwner || confirmName !== household.name}
                onClick={async () => {
                  await transfer.mutateAsync({ newOwnerUserId: newOwner, confirmName });
                  setDialog(null);
                }}
              >
                Transfer ownership
              </Button>
            </>
          }
        >
          <p>The new owner gets full control, including deleting the household. You will become an administrator.</p>
          <div className="mt-4 grid gap-3 text-ink">
            <Select label="New owner" name="newOwner" value={newOwner} onChange={(e) => setNewOwner(e.target.value)}>
              <option value="">Choose a member</option>
              {others.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.displayName} ({ROLE_LABELS[m.role]})
                </option>
              ))}
            </Select>
            <Input label="Type the household name to confirm" name="confirmTransfer" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />
            <InlineError error={transfer.error} />
          </div>
        </Dialog>
      )}
    </>
  );
}
