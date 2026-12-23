import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { canGrantRole, canManageMember, HOUSEHOLD_ROLES, ROLE_LABELS, type HouseholdRole, type InvitationDto, type MemberDto } from '@homelink/contracts';
import { Badge, Button, Dialog, ErrorState, InlineError, Input, LoadingState, PageHeader, PermissionDenied, Section, Select } from '../components/ui';
import { dateTime, relativeTime } from '../lib/format';
import { useCurrentHousehold } from '../lib/household';
import { useCreateInvitation, useInvitations, useMembers, useRemoveMember, useRevokeInvitation, useUpdateMember } from '../lib/queries';

type Assignable = Exclude<HouseholdRole, 'owner'>;

const ROLE_SUMMARY: Record<HouseholdRole, string> = {
  owner: 'Everything, including deleting the household and transferring ownership.',
  admin: 'Manages members, gateways and settings. Cannot delete the household.',
  network_manager: 'Pairs and manages gateways, runs diagnostics and commands, names devices.',
  member: 'Sees the network and devices and can run diagnostics.',
  viewer: 'Read-only view of network health and devices.',
};

export function inviteLink(token: string) {
  return `${window.location.origin}/invite#token=${token}`;
}

function InviteForm({ householdId, actorRole, onCreated }: { householdId: string; actorRole: HouseholdRole; onCreated: (inv: InvitationDto) => void }) {
  const create = useCreateInvitation(householdId);
  const grantable = HOUSEHOLD_ROLES.filter((r): r is Assignable => r !== 'owner' && canGrantRole(actorRole, r));
  const [role, setRole] = useState<Assignable>(grantable.includes('member') ? 'member' : (grantable[grantable.length - 1] ?? 'viewer'));
  const [email, setEmail] = useState('');
  const [hours, setHours] = useState(72);

  return (
    <form
      className="grid gap-4 md:grid-cols-[1fr_1fr_auto_auto] md:items-end"
      onSubmit={async (e) => {
        e.preventDefault();
        const res = await create.mutateAsync({ role, email: email.trim() || undefined, expiresInHours: hours });
        setEmail('');
        onCreated(res.invitation);
      }}
    >
      <Select label="Role" name="role" value={role} onChange={(e) => setRole(e.target.value as Assignable)} hint={ROLE_SUMMARY[role]}>
        {grantable.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABELS[r]}
          </option>
        ))}
      </Select>
      <Input
        label="Restrict to email (optional)"
        name="email"
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        hint="Only an account with this verified email can accept."
      />
      <Select label="Expires in" name="hours" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
        <option value={24}>1 day</option>
        <option value={72}>3 days</option>
        <option value={168}>7 days</option>
      </Select>
      <Button type="submit" busy={create.isPending} className="md:mb-[1.6rem]">
        Create invitation
      </Button>
      <div className="md:col-span-4">
        <InlineError error={create.error} />
      </div>
    </form>
  );
}

function NewInvitationLink({ invitation, onClose }: { invitation: InvitationDto; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const link = invitation.token ? inviteLink(invitation.token) : '';
  return (
    <div role="status" className="mt-4 grid gap-3 rounded-xl border border-accent/30 bg-accent/10 p-4">
      <p className="text-sm">
        <strong>Share this link privately.</strong> It is shown only once and works until {dateTime(invitation.expiresAt)}. Home Link
        does not send invitation emails yet.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <code className="block max-w-full overflow-x-auto rounded-lg border border-line/15 bg-black/30 px-3 py-2 font-mono text-xs text-brand-sky">{link}</code>
        <Button
          variant="ghost"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? 'Copied' : 'Copy link'}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}

function MemberRow({ m, actorRole, canManage, householdId, onRemove }: { m: MemberDto; actorRole: HouseholdRole; canManage: boolean; householdId: string; onRemove: (m: MemberDto) => void }) {
  const update = useUpdateMember(householdId);
  const manageable = canManage && !m.isYou && canManageMember(actorRole, m.role);
  const options = HOUSEHOLD_ROLES.filter((r): r is Assignable => r !== 'owner' && canGrantRole(actorRole, r));
  return (
    <li className="grid gap-3 py-4 sm:grid-cols-[1fr_auto] sm:items-center">
      <div className="min-w-0">
        <p className="font-medium">
          {m.displayName} {m.isYou && <span className="text-sm font-normal text-muted">(you)</span>}
        </p>
        <p className="truncate text-sm text-muted">
          {m.email ?? 'Email hidden'} · joined {relativeTime(m.joinedAt)}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {manageable ? (
          <>
            <label className="sr-only" htmlFor={`role-${m.userId}`}>
              Role for {m.displayName}
            </label>
            <select
              id={`role-${m.userId}`}
              value={m.role}
              disabled={update.isPending}
              onChange={(e) => update.mutate({ userId: m.userId, role: e.target.value as Assignable })}
              className="min-h-[40px] rounded-xl border border-line/20 bg-surface/5 px-3 text-sm text-ink"
            >
              {options.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
            <Button variant="danger" onClick={() => onRemove(m)}>
              Remove
            </Button>
          </>
        ) : (
          <Badge tone={m.role === 'owner' ? 'accent' : 'neutral'}>{ROLE_LABELS[m.role]}</Badge>
        )}
      </div>
      {update.isError && (
        <div className="sm:col-span-2">
          <InlineError error={update.error} />
        </div>
      )}
    </li>
  );
}

export function MembersPage() {
  const { householdId, household, can } = useCurrentHousehold();
  const navigate = useNavigate();
  const members = useMembers(householdId, can('members.read'));
  const invitations = useInvitations(householdId, can('members.invite'));
  const revokeInv = useRevokeInvitation(householdId);
  const remove = useRemoveMember(householdId);
  const [created, setCreated] = useState<InvitationDto | null>(null);
  const [removing, setRemoving] = useState<MemberDto | null>(null);
  const [leaving, setLeaving] = useState(false);

  if (!household) return <LoadingState label="Loading members" />;
  if (!can('members.read')) return <PermissionDenied what="The member list" who="household members" />;
  if (members.isPending) return <LoadingState label="Loading members" />;
  if (members.isError) return <ErrorState error={members.error} onRetry={() => void members.refetch()} />;

  const me = members.data.find((m) => m.isYou);
  const pending = (invitations.data ?? []).filter((i) => i.status === 'pending');

  return (
    <>
      <PageHeader eyebrow={household.name} title="Members & access" />
      <div className="grid gap-4">
        <Section eyebrow={`${members.data.length} member${members.data.length === 1 ? '' : 's'}`} title="People in this household">
          <ul className="divide-y divide-line/10">
            {members.data.map((m) => (
              <MemberRow key={m.userId} m={m} actorRole={household.role} canManage={can('members.manage')} householdId={householdId} onRemove={setRemoving} />
            ))}
          </ul>
          {me && me.role !== 'owner' && (
            <div className="mt-4 border-t border-line/10 pt-4">
              <Button variant="ghost" onClick={() => setLeaving(true)}>
                Leave this household
              </Button>
            </div>
          )}
        </Section>

        {can('members.invite') && (
          <Section eyebrow="Invitations" title="Invite someone">
            <InviteForm householdId={householdId} actorRole={household.role} onCreated={setCreated} />
            {created && <NewInvitationLink invitation={created} onClose={() => setCreated(null)} />}
            <h3 className="mb-2 mt-6 text-sm font-semibold">Pending invitations</h3>
            {invitations.isPending ? (
              <p className="text-sm text-muted">Loading…</p>
            ) : invitations.isError ? (
              <InlineError error={invitations.error} />
            ) : pending.length === 0 ? (
              <p className="text-sm text-muted">No pending invitations.</p>
            ) : (
              <ul className="divide-y divide-line/10">
                {pending.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <span>
                      <Badge>{ROLE_LABELS[i.role]}</Badge>
                      <span className="ml-2 text-muted">
                        {i.email ? `for ${i.email}` : 'anyone with the link'} · expires {relativeTime(i.expiresAt)} · by {i.createdBy}
                      </span>
                    </span>
                    <Button variant="ghost" busy={revokeInv.isPending && revokeInv.variables === i.id} onClick={() => revokeInv.mutate(i.id)}>
                      Revoke
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}

        <Section eyebrow="Roles" title="What each role can do">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            {HOUSEHOLD_ROLES.map((r) => (
              <div key={r}>
                <dt className="font-medium">{ROLE_LABELS[r]}</dt>
                <dd className="text-muted">{ROLE_SUMMARY[r]}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs text-muted">Permissions are enforced by the Home Link server for every request, not only hidden in this app.</p>
        </Section>
      </div>

      {removing && (
        <Dialog
          title={`Remove ${removing.displayName}?`}
          onClose={() => setRemoving(null)}
          actions={
            <>
              <Button variant="ghost" onClick={() => setRemoving(null)} autoFocus>
                Cancel
              </Button>
              <Button
                variant="danger"
                busy={remove.isPending}
                onClick={async () => {
                  await remove.mutateAsync(removing.userId);
                  setRemoving(null);
                }}
              >
                Remove member
              </Button>
            </>
          }
        >
          They lose access to this household immediately. Their account is not deleted.
          <InlineError error={remove.error} />
        </Dialog>
      )}
      {leaving && me && (
        <Dialog
          title={`Leave ${household.name}?`}
          onClose={() => setLeaving(false)}
          actions={
            <>
              <Button variant="ghost" onClick={() => setLeaving(false)} autoFocus>
                Stay
              </Button>
              <Button
                variant="danger"
                busy={remove.isPending}
                onClick={async () => {
                  await remove.mutateAsync(me.userId);
                  navigate('/', { replace: true });
                }}
              >
                Leave household
              </Button>
            </>
          }
        >
          You will need a new invitation to rejoin.
          <InlineError error={remove.error} />
        </Dialog>
      )}
    </>
  );
}
