import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { useAuth } from './lib/auth';
import { ActivityPage } from './pages/ActivityPage';
import { LoginPage, RegisterPage, safeFrom } from './pages/AuthPage';
import { DevicesPage } from './pages/DevicesPage';
import { GatewaysPage } from './pages/GatewaysPage';
import { HomeRedirect, OnboardingPage } from './pages/OnboardingPage';
import { OverviewPage } from './pages/OverviewPage';
import { SettingsPage } from './pages/SettingsPage';
import { AccountPage } from './pages/AccountPage';
import { AdminPage } from './pages/AdminPage';
import { DiagnosticsPage } from './pages/DiagnosticsPage';
import { InvitePage } from './pages/InvitePage';
import { MembersPage } from './pages/MembersPage';
import { NetworkPage } from './pages/NetworkPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage } from './pages/AccountRecoveryPages';
import { Logo } from './components/Logo';
import { Button, ButtonLink } from './components/ui';

function Splash() {
  return (
    <div role="status" className="flex min-h-dvh items-center justify-center">
      <Logo className="h-12 w-12 animate-pulse" />
      <span className="sr-only">Loading Home Link…</span>
    </div>
  );
}

/** The server gave no answer, so the person may well still be signed in: offer a retry, not a sign-in form. */
function Unreachable() {
  const { retry } = useAuth();
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <div role="alert" className="glass flex max-w-md flex-col items-start gap-3 p-6">
        <Logo className="h-10 w-10" />
        <h1 className="text-lg font-semibold">Home Link cannot be reached</h1>
        <p className="text-sm text-muted">Check your internet connection. You have not been signed out, and this page tries again when your connection returns.</p>
        <Button onClick={retry}>Try again</Button>
      </div>
    </main>
  );
}

/** Notifications link to /devices/:id; the devices page shows the selection from ?device=. */
function DeviceLink() {
  const { householdId = '', deviceId = '' } = useParams();
  return <Navigate to={`/h/${encodeURIComponent(householdId)}/devices?device=${encodeURIComponent(deviceId)}`} replace />;
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { status, leftOnPurpose } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <Splash />;
  if (status === 'unreachable') return <Unreachable />;
  // After choosing to sign out, the next person should not land on this person's page.
  if (status === 'signed-out') return <Navigate to="/login" replace state={leftOnPurpose ? null : { from: location.pathname + location.search }} />;
  return <>{children}</>;
}

/** Account settings without a household, for people who do not belong to one (yet). */
function StandaloneAccount() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <ButtonLink to="/" variant="ghost" className="mb-6">
        Back
      </ButtonLink>
      <AccountPage />
    </main>
  );
}

/** Also the one place that sends people on after signing in, so an invitation or link they came from is kept. */
function PublicOnly({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <Splash />;
  if (status === 'unreachable') return <Unreachable />;
  if (status === 'signed-in') return <Navigate to={safeFrom(location.state)} replace />;
  return <>{children}</>;
}

/** The invitation page works signed in or out, but waits for the session check. */
function InviteGate() {
  const { status } = useAuth();
  if (status === 'loading') return <Splash />;
  if (status === 'unreachable') return <Unreachable />;
  return <InvitePage />;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
      <Route path="/register" element={<PublicOnly><RegisterPage /></PublicOnly>} />
      <Route path="/forgot-password" element={<PublicOnly><ForgotPasswordPage /></PublicOnly>} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/invite" element={<InviteGate />} />
      <Route path="/admin" element={<RequireAuth><AdminPage /></RequireAuth>} />
      <Route path="/" element={<RequireAuth><HomeRedirect /></RequireAuth>} />
      <Route path="/onboarding" element={<RequireAuth><OnboardingPage /></RequireAuth>} />
      <Route path="/account" element={<RequireAuth><StandaloneAccount /></RequireAuth>} />
      <Route path="/h/:householdId" element={<RequireAuth><AppShell /></RequireAuth>}>
        <Route index element={<OverviewPage />} />
        <Route path="devices" element={<DevicesPage />} />
        <Route path="devices/:deviceId" element={<DeviceLink />} />
        <Route path="gateways" element={<GatewaysPage />} />
        <Route path="activity" element={<ActivityPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="network" element={<NetworkPage />} />
        <Route path="diagnostics" element={<DiagnosticsPage />} />
        <Route path="members" element={<MembersPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
