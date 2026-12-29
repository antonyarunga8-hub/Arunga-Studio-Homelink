import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { passwordSchema, type AuthResponse } from '@homelink/contracts';
import { api, setSession } from '../lib/api';
import { useAuth } from '../lib/auth';
import { dateTime, relativeTime } from '../lib/format';
import { useRevokeSession, useSessions } from '../lib/queries';
import { useTheme, type ThemePreference } from '../lib/theme';
import { Badge, Button, Dialog, InlineError, Input, PageHeader, Section, Select } from '../components/ui';

function describeAgent(ua: string | null) {
  if (!ua) return 'Unknown device';
  if (/homelink-(android|ios)/i.test(ua)) return /android/i.test(ua) ? 'Home Link for Android' : 'Home Link for iOS';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

function Profile() {
  const { user, refreshUser } = useAuth();
  const [name, setName] = useState(user?.displayName ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [verify, setVerify] = useState<string | null>(null);
  return (
    <Section eyebrow="Profile" title="Your account">
      <form
        className="grid max-w-md gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          setError(null);
          try {
            await api('/api/v1/auth/me', { method: 'PATCH', json: { displayName: name.trim() } });
            await refreshUser();
          } catch (err) {
            setError(err);
          } finally {
            setSaving(false);
          }
        }}
      >
        <Input label="Display name" name="displayName" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        <InlineError error={error} />
        <div>
          <Button type="submit" busy={saving} disabled={!name.trim() || name.trim() === user?.displayName}>
            Save name
          </Button>
        </div>
      </form>
      <div className="mt-5 border-t border-line/10 pt-4 text-sm">
        <p className="flex flex-wrap items-center gap-2">
          <span className="break-all">{user?.email}</span>
          {user?.emailVerified ? <Badge tone="ok">Verified</Badge> : <Badge tone="warn">Not verified</Badge>}
        </p>
        {!user?.emailVerified && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button
              variant="ghost"
              onClick={async () => {
                try {
                  const r = await api<{ emailDelivery: string }>('/api/v1/auth/email/verify/request', { method: 'POST' });
                  if (r.emailDelivery === 'already_verified') await refreshUser();
                  setVerify(
                    r.emailDelivery === 'sent'
                      ? 'Check your inbox for a verification link.'
                      : r.emailDelivery === 'already_verified'
                        ? 'Your email address is already verified.'
                      : 'Email delivery is not set up on this server yet, so no link could be sent.',
                  );
                } catch (err) {
                  setVerify(err instanceof Error ? err.message : 'Could not send the link.');
                }
              }}
            >
              Send verification email
            </Button>
            {verify && <p role="status" className="text-muted">{verify}</p>}
          </div>
        )}
      </div>
    </Section>
  );
}

const changeForm = z
  .object({ currentPassword: z.string().min(1, 'Enter your current password'), newPassword: passwordSchema, confirm: z.string() })
  .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });

function ChangePassword() {
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const { register, handleSubmit, formState, reset } = useForm<z.infer<typeof changeForm>>({ resolver: zodResolver(changeForm) });
  return (
    <Section eyebrow="Security" title="Change password">
      <form
        noValidate
        className="grid max-w-md gap-4"
        onSubmit={handleSubmit(async (v) => {
          setError(null);
          setDone(false);
          try {
            const r = await api<AuthResponse>('/api/v1/auth/password/change', { method: 'POST', json: { currentPassword: v.currentPassword, newPassword: v.newPassword } });
            setSession(r);
            reset();
            setDone(true);
          } catch (err) {
            setError(err);
          }
        })}
      >
        <Input label="Current password" type="password" autoComplete="current-password" {...register('currentPassword')} error={formState.errors.currentPassword?.message} />
        <Input label="New password" type="password" autoComplete="new-password" hint="At least 12 characters." {...register('newPassword')} error={formState.errors.newPassword?.message} />
        <Input label="Confirm new password" type="password" autoComplete="new-password" {...register('confirm')} error={formState.errors.confirm?.message} />
        <InlineError error={error} />
        {done && <p role="status" className="text-sm text-ok">Password changed. Your other sessions were signed out.</p>}
        <div>
          <Button type="submit" busy={formState.isSubmitting}>
            Change password
          </Button>
        </div>
      </form>
    </Section>
  );
}

function Sessions() {
  const sessions = useSessions();
  const revoke = useRevokeSession();
  const { logoutEverywhere } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <Section eyebrow="Sessions" title="Where you're signed in">
      {sessions.isPending ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : sessions.isLoadingError ? (
        <InlineError error={sessions.error} />
      ) : (
        <ul className="divide-y divide-line/10">
          {sessions.data.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <span>
                <span className="font-medium">{describeAgent(s.userAgent)}</span>
                {s.current && <Badge tone="accent" className="ml-2">This browser</Badge>}
                <span className="block text-muted">
                  Signed in {dateTime(s.createdAt)} · active {relativeTime(s.lastUsedAt)}
                </span>
              </span>
              {!s.current && (
                <Button variant="ghost" busy={revoke.isPending && revoke.variables === s.id} onClick={() => revoke.mutate(s.id)}>
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <InlineError error={revoke.error} />
      <div className="mt-4 border-t border-line/10 pt-4">
        <p className="mb-3 text-sm text-muted">Signs you out everywhere, including here. Use this if you think someone else has access to your account.</p>
        <Button
          variant="danger"
          busy={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await logoutEverywhere();
            } catch (err) {
              setError(err);
            } finally {
              setBusy(false);
            }
          }}
        >
          Sign out everywhere
        </Button>
        {error != null && (
          <p role="alert" className="mt-3 text-sm text-bad">
            Your other sessions are still signed in: {error instanceof Error ? error.message : 'something went wrong.'}
          </p>
        )}
      </div>
    </Section>
  );
}

function Privacy() {
  const { signOutLocally } = useAuth();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<unknown>(null);
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [deleteError, setDeleteError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  return (
    <Section eyebrow="Privacy" title="Your data" className="lg:col-span-2">
      <p className="max-w-prose text-sm text-muted">
        Under the Kenya Data Protection Act, 2019 you can obtain a copy of your personal data and ask for it to be deleted. The export
        contains your profile, memberships, notifications and the audit events you performed.
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button
          variant="ghost"
          busy={exporting}
          onClick={async () => {
            setExporting(true);
            setExportError(null);
            try {
              const data = await api<unknown>('/api/v1/home-link/account/export');
              const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
              const a = document.createElement('a');
              a.href = url;
              a.download = 'home-link-account-export.json';
              a.click();
              URL.revokeObjectURL(url);
            } catch (err) {
              setExportError(err);
            } finally {
              setExporting(false);
            }
          }}
        >
          Download my data
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            setPassword('');
            setConfirm('');
            setDeleteError(null);
            setDeleting(true);
          }}
        >
          Delete my account
        </Button>
      </div>
      <InlineError error={exportError} />
      {deleting && (
        <Dialog
          title="Delete your Home Link account?"
          onClose={() => setDeleting(false)}
          actions={
            <>
              <Button variant="ghost" onClick={() => setDeleting(false)} autoFocus>
                Keep my account
              </Button>
              <Button
                variant="danger"
                busy={busy}
                disabled={confirm !== 'DELETE' || !password}
                onClick={async () => {
                  setBusy(true);
                  setDeleteError(null);
                  try {
                    await api('/api/v1/home-link/account/delete', { method: 'POST', json: { password, confirm: 'DELETE' } });
                    signOutLocally();
                  } catch (err) {
                    setDeleteError(err);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Delete permanently
              </Button>
            </>
          }
        >
          <p>
            This cannot be undone. Households you own alone are deleted with all their gateways and history. If you own a household other
            people use, transfer ownership first. Security audit records are kept with your name removed.
          </p>
          <div className="mt-4 grid gap-3 text-ink">
            <Input label="Password" type="password" name="deletePassword" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <Input label='Type "DELETE" to confirm' name="deleteConfirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            <InlineError error={deleteError} />
          </div>
        </Dialog>
      )}
    </Section>
  );
}

export function AccountPage() {
  const { preference, setPreference } = useTheme();
  return (
    <>
      <PageHeader
        title="Account & security"
        actions={
          <Select label="Appearance" name="theme" value={preference} onChange={(e) => setPreference(e.target.value as ThemePreference)} className="w-48">
            <option value="system">Match system</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </Select>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Profile />
        <ChangePassword />
        <div className="lg:col-span-2">
          <Sessions />
        </div>
        <Privacy />
      </div>
    </>
  );
}
