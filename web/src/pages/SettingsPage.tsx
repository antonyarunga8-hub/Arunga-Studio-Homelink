import { useState } from 'react';
import { Button, Glass, PageHeader } from '../components/ui';
import { useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';

export function SettingsPage() {
  const { user, logout, logoutEverywhere } = useAuth();
  const { theme, toggle } = useTheme();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <PageHeader title="Account & security" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Glass className="p-6">
          <p className="eyebrow">Account</p>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">Name</dt>
            <dd>{user?.displayName}</dd>
            <dt className="text-muted">Email</dt>
            <dd className="break-all">{user?.email}</dd>
          </dl>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="ghost" onClick={toggle}>
              Use {theme === 'dark' ? 'light' : 'dark'} theme
            </Button>
            <Button variant="ghost" onClick={() => void logout()}>
              Sign out
            </Button>
          </div>
        </Glass>
        <Glass className="p-6">
          <p className="eyebrow">Sessions</p>
          <p className="mt-3 text-sm text-muted">
            Signs you out on every browser and device, and invalidates all access tokens immediately. Use this if you think someone else
            has access to your account.
          </p>
          <Button
            className="mt-5"
            variant="danger"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await logoutEverywhere();
              } finally {
                setBusy(false);
              }
            }}
          >
            Sign out everywhere
          </Button>
        </Glass>
        <Glass className="p-6 lg:col-span-2">
          <p className="eyebrow">Privacy</p>
          <p className="mt-3 max-w-prose text-sm text-muted">
            Data export and account deletion are not yet available in this build. Until they are, contact ArungaStudio support to exercise
            your rights under the Kenya Data Protection Act, 2019.
          </p>
        </Glass>
      </div>
    </>
  );
}
