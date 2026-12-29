import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ROLE_PERMISSIONS, type DeviceDto, type HouseholdRole, type TelemetryPointDto } from '@homelink/contracts';
import { App } from './App';
import { LatencyChart } from './components/LatencyChart';
import { api, setSession, setSessionLostHandler } from './lib/api';
import { AuthProvider } from './lib/auth';

/** Whole-app tests with a stubbed fetch; NOT a stand-in for the real API. */
type Reply = { status?: number; body?: unknown };
type Handler = (path: string, method: string) => Reply | 'offline';
let calls: { path: string; method: string }[] = [];
function stub(handler: Handler) {
  calls = [];
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ path, method });
    const r = handler(path, method);
    if (r === 'offline') throw new TypeError('Failed to fetch');
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status ?? 200 });
  });
}
const user = { id: 'u1', email: 'me@example.test', displayName: 'Me', emailVerified: true, platformRole: 'none', createdAt: '2026-01-01T00:00:00Z' };
const session = { user, accessToken: 't', accessTokenExpiresAt: '' };
const refused: Reply = { status: 401, body: { error: { code: 'unauthorized', message: 'Session expired' } } };
const device = (over: Partial<DeviceDto> = {}) =>
  ({
    id: 'd1', gatewayId: 'g1', displayName: 'Test TV', label: 'Test TV', hostname: null, ipv4: '192.168.1.9', mac: 'aa:bb:cc:00:00:01', macMasked: false,
    category: 'unknown', categorySource: 'none', group: null, ownerLabel: null, restricted: false, connection: 'wifi', band: null, signalDbm: null,
    online: true, presence: 'online', firstSeenAt: '2026-01-01T00:00:00Z', lastSeenAt: '2026-01-01T00:00:00Z', source: 'reported_by_router', identity: 'labelled', randomizedMac: false,
    ...over,
  }) as unknown as DeviceDto;

function app(role: HouseholdRole, devices: DeviceDto[], extra: Handler = () => ({ status: 404, body: { error: { code: 'not_found', message: 'x' } } })): Handler {
  return (path, method) => {
    if (path.endsWith('/auth/refresh')) return { body: session };
    if (path.endsWith('/households')) return { body: { items: [{ id: 'h1', name: 'Test Home', timezone: 'UTC', role, permissions: [...ROLE_PERMISSIONS[role]], createdAt: '' }] } };
    if (path.endsWith('/devices')) return { body: { items: devices } };
    if (path.includes('/devices/') && method === 'GET') return { body: { device: devices[0], events: [] } };
    return extra(path, method);
  };
}
const open = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

afterEach(async () => {
  await new Promise((r) => setTimeout(r, 0)); // the shared refresh promise is released on the next tick
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  setSession(null);
});

describe('session', () => {
  it('does not show the sign-in form when the server cannot be reached, and recovers', async () => {
    let online = false;
    const h = app('owner', [device()]);
    stub((p, m) => (online ? h(p, m) : 'offline'));
    open('/h/h1/devices');
    expect(await screen.findByText('Home Link cannot be reached')).toBeInTheDocument();
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
    online = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Connected devices')).toBeInTheDocument();
  });

  it('treats a server error during refresh as unreachable, a refusal as signed out', async () => {
    stub(() => ({ status: 503, body: { error: { code: 'unavailable', message: 'x' } } }));
    const view = open('/');
    expect(await screen.findByText('Home Link cannot be reached')).toBeInTheDocument();
    view.unmount();
    stub(() => refused);
    open('/');
    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
  });

  it('keeps the session when a refresh fails mid-use because of the network', async () => {
    const lost = vi.fn();
    setSessionLostHandler(lost);
    stub((p) => (p.endsWith('/refresh') ? 'offline' : refused));
    await expect(api('/api/v1/x')).rejects.toMatchObject({ code: 'network' });
    expect(lost).not.toHaveBeenCalled();
  });

  it('never continues as a different person who signed in from another tab', async () => {
    const lost = vi.fn();
    setSessionLostHandler(lost);
    setSession(session as never);
    stub((p) => (p.endsWith('/refresh') ? { body: { ...session, user: { ...user, id: 'someone-else' } } } : refused));
    await expect(api('/api/v1/x')).rejects.toMatchObject({ status: 401 });
    expect(lost).toHaveBeenCalledOnce();
    expect(calls.filter((c) => c.path === '/api/v1/x')).toHaveLength(1);
  });

  it('takes turns with other tabs when refreshing', async () => {
    const request = vi.fn((_name: string, fn: () => unknown) => fn());
    vi.stubGlobal('navigator', Object.assign(Object.create(window.navigator), { locks: { request } }));
    stub((p) => (p.endsWith('/refresh') ? { body: session } : refused));
    await api('/api/v1/x').catch(() => undefined);
    expect(request).toHaveBeenCalledWith('hl-refresh', expect.any(Function));
  });

  it('finishes a sign-out that could not reach the server instead of signing back in', async () => {
    localStorage.setItem('hl_logout_pending', '1');
    stub((p) => (p.endsWith('/logout') ? { status: 204 } : { body: session }));
    open('/');
    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(calls.map((c) => c.path)).toEqual(['/api/v1/auth/logout']);
    expect(localStorage.getItem('hl_logout_pending')).toBeNull();
  });
});

describe('devices', () => {
  it('opens the device a notification links to', async () => {
    stub(app('owner', [device()]));
    open('/h/h1/devices/d1');
    expect(await screen.findByRole('heading', { name: 'Test TV' })).toBeInTheDocument();
  });

  it('says "not confirmed" when the gateway has no recent list', async () => {
    stub(app('owner', [device({ online: false, presence: 'unknown' })]));
    open('/h/h1/devices?device=d1');
    expect(await screen.findByText(/^Not confirmed · last seen/)).toBeInTheDocument();
    expect(screen.queryByText(/^Offline ·/)).not.toBeInTheDocument();
  });

  it('removes a device only after confirmation, and only for roles that may', async () => {
    stub(app('owner', [device()], (_p, m) => (m === 'DELETE' ? { status: 204 } : { status: 404, body: { error: { code: 'not_found', message: 'x' } } })));
    const view = open('/h/h1/devices?device=d1');
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from list' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Remove device', hidden: true }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path.endsWith('/devices/d1'))).toBe(true));
    view.unmount();
    stub(app('viewer', [device()]));
    open('/h/h1/devices?device=d1');
    await screen.findByRole('heading', { name: 'Test TV' });
    expect(screen.queryByRole('button', { name: 'Remove from list' })).not.toBeInTheDocument();
  });
});

describe('activity', () => {
  it('loads older pages and keeps the list if that fails', async () => {
    const event = (id: string, action: string) => ({ id, at: '2026-01-02T00:00:00Z', actorType: 'user', actorLabel: 'Me', action, targetType: null, targetId: null, outcome: 'success', metadata: {} });
    let fail = true;
    stub(
      app('owner', [], (p) => {
        if (p.includes('/audit') && p.includes('before=')) return fail ? { status: 500, body: { error: { code: 'x', message: 'x' } } } : { body: { items: [event('2', 'member.leave')], nextBefore: null } };
        if (p.includes('/audit')) return { body: { items: [event('1', 'device.remove')], nextBefore: '2026-01-02T00:00:00.000Z' } };
        return { status: 404, body: { error: { code: 'not_found', message: 'x' } } };
      }),
    );
    open('/h/h1/activity');
    fireEvent.click(await screen.findByRole('button', { name: 'Load older' }));
    expect(await screen.findByText('Could not load older entries.')).toBeInTheDocument();
    expect(screen.getByText('Removed a device from the list')).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Load older' }));
    expect(await screen.findByText('Left the household')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load older' })).not.toBeInTheDocument();
  });
});

describe('LatencyChart', () => {
  it('leaves a gap where no reports arrived', () => {
    const at = (min: number) => ({ observedAt: new Date(Date.UTC(2026, 0, 1, 0, min)).toISOString(), internetReachable: true, medianLatencyMs: 20, packetLossPct: 0 }) as TelemetryPointDto;
    const { container } = render(<LatencyChart points={[at(0), at(1), at(2), at(60), at(61)]} />);
    expect(container.querySelectorAll('path[fill="none"]')).toHaveLength(2);
  });
});
