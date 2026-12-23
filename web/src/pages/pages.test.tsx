import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ROLE_PERMISSIONS, type HouseholdDto, type HouseholdRole } from '@homelink/contracts';
import { AuthProvider } from '../lib/auth';
import { useTheme } from '../lib/theme';
import { CommandHistory } from './DiagnosticsPage';
import { InvitePage } from './InvitePage';
import { MembersPage } from './MembersPage';

/** Unit-test fetch stub: routes by path; NOT a stand-in for the real API. */
type Handler = (url: string, init?: RequestInit) => { status?: number; body?: unknown };
function mockFetch(handler: Handler) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const r = handler(url, init);
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  });
  return calls;
}

const user = { id: 'u1', email: 'me@example.test', displayName: 'Me', emailVerified: true, platformRole: 'none', createdAt: '2026-01-01T00:00:00Z' };
const household = (role: HouseholdRole): HouseholdDto => ({
  id: 'h1',
  name: 'Test Home',
  timezone: 'Africa/Nairobi',
  role,
  permissions: [...ROLE_PERMISSIONS[role]],
  createdAt: '2026-01-01T00:00:00Z',
});

function renderAt(path: string, element: React.ReactNode, route = '/h/:householdId/members') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={route} element={element} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

const members = [
  { userId: 'u1', displayName: 'Me', email: 'me@example.test', role: 'owner', joinedAt: '2026-01-01T00:00:00Z', isYou: true },
  { userId: 'u2', displayName: 'Guest Person', email: null, role: 'viewer', joinedAt: '2026-01-02T00:00:00Z', isYou: false },
];

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

describe('MembersPage permissions', () => {
  it('lets an owner manage members and invite', async () => {
    mockFetch((url) => {
      if (url.endsWith('/auth/refresh')) return { body: { user, accessToken: 't', accessTokenExpiresAt: '' } };
      if (url.endsWith('/households')) return { body: { items: [household('owner')] } };
      if (url.endsWith('/members')) return { body: { items: members } };
      if (url.endsWith('/invitations')) return { body: { items: [] } };
      return { status: 404, body: { error: { code: 'not_found', message: url } } };
    });
    renderAt('/h/h1/members', <MembersPage />);
    expect(await screen.findByText('Guest Person')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create invitation' })).toBeInTheDocument();
    // Owner role can never be granted through an invitation.
    expect(screen.queryByRole('option', { name: 'Owner' })).not.toBeInTheDocument();
  });

  it('shows a read-only list to a guest, with no management controls', async () => {
    const calls = mockFetch((url) => {
      if (url.endsWith('/auth/refresh')) return { body: { user, accessToken: 't', accessTokenExpiresAt: '' } };
      if (url.endsWith('/households')) return { body: { items: [household('member')] } };
      if (url.endsWith('/members')) return { body: { items: members.map((m) => ({ ...m, email: null })) } };
      return { status: 403, body: { error: { code: 'forbidden', message: 'no' } } };
    });
    renderAt('/h/h1/members', <MembersPage />);
    expect(await screen.findByText('Guest Person')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create invitation' })).not.toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith('/invitations'))).toBe(false);
  });
});

describe('InvitePage', () => {
  it('asks a signed-out visitor to sign in and keeps the token out of the URL', async () => {
    mockFetch(() => ({ status: 401, body: { error: { code: 'unauthorized', message: 'no' } } }));
    window.history.replaceState(null, '', '/invite#token=' + 'a'.repeat(43));
    renderAt('/invite', <InvitePage />, '/invite');
    expect(await screen.findByRole('link', { name: 'Sign in to continue' })).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    expect(sessionStorage.getItem('hl_invite_token')).toBe('a'.repeat(43));
  });

  it('previews then accepts for a signed-in user', async () => {
    const calls = mockFetch((url) => {
      if (url.endsWith('/auth/refresh')) return { body: { user, accessToken: 't', accessTokenExpiresAt: '' } };
      if (url.endsWith('/invitations/preview')) return { body: { householdName: 'Beach House', role: 'member', invitedBy: 'Ann', expiresAt: '2099-01-01T00:00:00Z', emailRestricted: false } };
      if (url.endsWith('/invitations/accept')) return { body: { householdId: 'h9', role: 'member' } };
      if (url.endsWith('/households')) return { body: { items: [] } };
      return { status: 404 };
    });
    sessionStorage.setItem('hl_invite_token', 'b'.repeat(43));
    renderAt('/invite', <InvitePage />, '/invite');
    expect(await screen.findByText('Beach House')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Accept and join' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/invitations/accept'))).toBe(true));
    const accept = calls.find((c) => c.url.endsWith('/invitations/accept'))!;
    expect(JSON.parse(String(accept.init?.body))).toEqual({ token: 'b'.repeat(43) });
  });
});

describe('CommandHistory', () => {
  it('renders each diagnostic check and labels unsupported checks honestly', async () => {
    mockFetch((url) => {
      if (url.endsWith('/auth/refresh')) return { body: { user, accessToken: 't', accessTokenExpiresAt: '' } };
      if (url.includes('/commands')) {
        return {
          body: {
            items: [
              {
                id: 'c1', gatewayId: 'g1', type: 'diagnostics.run', label: 'Run network diagnostics', params: {}, status: 'failed', disruptive: false,
                requestedBy: 'Me', createdAt: '2026-12-23T08:00:00Z', expiresAt: '2026-12-23T08:10:00Z', deliveredAt: null, completedAt: null, error: 'One or more checks failed.',
                result: {
                  checks: [
                    { check: 'gateway', outcome: 'unsupported', detail: 'This gateway type cannot check the local network path.', measuredAt: '' },
                    { check: 'dns', outcome: 'fail', detail: 'Could not look up example.com.', measuredAt: '' },
                    { check: 'internet', outcome: 'pass', latencyMs: 41, detail: '3 of 3 test connections succeeded.', measuredAt: '' },
                  ],
                },
              },
            ],
          },
        };
      }
      return { status: 404 };
    });
    renderAt('/h/h1/diagnostics', <CommandHistory householdId="h1" canRun />, '/h/:householdId/diagnostics');
    expect(await screen.findByText('Not supported')).toBeInTheDocument();
    expect(screen.getByText('Fail')).toBeInTheDocument();
    expect(screen.getByText('Pass')).toBeInTheDocument();
    expect(screen.getByText('Finished with problems')).toBeInTheDocument();
  });
});

describe('useTheme', () => {
  function Probe() {
    const { theme, preference, setPreference } = useTheme();
    return (
      <button onClick={() => setPreference(preference === 'system' ? 'light' : 'system')}>
        {preference}:{theme}
      </button>
    );
  }
  it('supports an explicit choice and returning to the system setting', async () => {
    render(<Probe />);
    const btn = screen.getByRole('button');
    expect(btn.textContent).toMatch(/^system:/);
    await act(async () => fireEvent.click(btn));
    expect(btn.textContent).toBe('light:light');
    expect(localStorage.getItem('hl-theme')).toBe('light');
    await act(async () => fireEvent.click(btn));
    expect(btn.textContent).toMatch(/^system:/);
    expect(localStorage.getItem('hl-theme')).toBeNull();
  });
});
