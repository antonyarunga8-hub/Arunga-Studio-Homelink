import type {
  AdminGatewayDto,
  AdminHouseholdDto,
  AdminUserDto,
  CommandDto,
  CommandType,
  DeviceEventDto,
  HouseholdRole,
  IncidentDto,
  InvitationDto,
  InvitationPreviewDto,
  MemberDto,
  NetworkSummaryDto,
  NotificationDto,
  NotificationPreferences,
  SessionDto,
  TroubleshootReport,
  UserDto,
} from '@homelink/contracts';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import type {
  AuditEventDto,
  CreateHouseholdInput,
  DeviceDto,
  EnrollmentDto,
  GatewayDto,
  HouseholdDto,
  OverviewDto,
  TelemetryPointDto,
  UpdateDeviceInput,
} from '@homelink/contracts';
import { api } from './api';

const base = (hid: string) => `/api/v1/home-link/households/${encodeURIComponent(hid)}`;
const LIVE = 30_000; // refresh live views every 30 s; telemetry arrives every 60 s

interface Page<T> {
  items: T[];
  nextBefore: string | null;
}

/**
 * A newest-first list with "load older". `data.items` holds every loaded page
 * and `data.first` the first response (for totals sent alongside the list).
 */
function usePaged<T, P extends Page<T> = Page<T>>(
  queryKey: unknown[],
  path: string,
  opts: { enabled?: boolean; refetchInterval?: number | ((items: T[]) => number) } = {},
) {
  const { enabled, refetchInterval } = opts;
  return useInfiniteQuery({
    queryKey,
    enabled,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<P>(pageParam ? `${path}&before=${encodeURIComponent(pageParam)}` : path),
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    select: (d: InfiniteData<P, string | null>) => ({ items: d.pages.flatMap((p) => p.items), first: d.pages[0]! }),
    refetchInterval:
      typeof refetchInterval === 'function' ? (q) => refetchInterval(q.state.data?.pages.flatMap((p) => p.items) ?? []) : refetchInterval,
  });
}

export const useHouseholds = () =>
  useQuery({ queryKey: ['households'], queryFn: () => api<{ items: HouseholdDto[] }>('/api/v1/home-link/households').then((r) => r.items) });

export function useCreateHousehold() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateHouseholdInput) => api<HouseholdDto>('/api/v1/home-link/households', { method: 'POST', json: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['households'] }),
  });
}

export const useOverview = (hid: string) =>
  useQuery({ queryKey: ['overview', hid], queryFn: () => api<OverviewDto>(`${base(hid)}/overview`), refetchInterval: LIVE });

/** Keeps the page in place while its filter changes, but never shows one household's data under another. */
const sameHousehold =
  (hid: string | undefined) =>
  <T,>(previous: T | undefined, query?: { queryKey: readonly unknown[] }) =>
    query?.queryKey[1] === hid ? previous : undefined;

export const useTelemetry = (hid: string, hours = 24) =>
  useQuery({
    placeholderData: sameHousehold(hid),
    queryKey: ['telemetry', hid, hours],
    queryFn: () => api<{ items: TelemetryPointDto[] }>(`${base(hid)}/telemetry?hours=${hours}&limit=300`).then((r) => r.items),
    refetchInterval: LIVE,
  });

export const useDevices = (hid: string) =>
  useQuery({ queryKey: ['devices', hid], queryFn: () => api<{ items: DeviceDto[] }>(`${base(hid)}/devices`).then((r) => r.items), refetchInterval: LIVE });

export function useUpdateDevice(hid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateDeviceInput & { id: string }) =>
      api<DeviceDto>(`${base(hid)}/devices/${encodeURIComponent(id)}`, { method: 'PATCH', json: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['devices', hid] }),
  });
}

export function useRemoveDevice(hid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`${base(hid)}/devices/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['devices', hid] });
      void qc.invalidateQueries({ queryKey: ['overview', hid] });
    },
  });
}

export const useGateways = (hid: string) =>
  useQuery({ queryKey: ['gateways', hid], queryFn: () => api<{ items: GatewayDto[] }>(`${base(hid)}/gateways`).then((r) => r.items), refetchInterval: LIVE });

export function useCreateEnrollment(hid: string) {
  return useMutation({
    mutationFn: (gatewayName: string) => api<EnrollmentDto>(`${base(hid)}/gateways/enrollments`, { method: 'POST', json: { gatewayName } }),
  });
}

export function useRevokeGateway(hid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (gatewayId: string) => api<GatewayDto>(`${base(hid)}/gateways/${encodeURIComponent(gatewayId)}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['gateways', hid] });
      void qc.invalidateQueries({ queryKey: ['overview', hid] });
    },
  });
}

export const useAudit = (hid: string, enabled = true) =>
  usePaged<AuditEventDto>(['audit', hid], `${base(hid)}/audit?limit=50`, { enabled });

/* ---------- Household management ---------- */

export function useUpdateHousehold(hid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name?: string; timezone?: string }) => api<HouseholdDto>(base(hid), { method: 'PATCH', json: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['households'] }),
  });
}

export function useDeleteHousehold(hid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (confirmName: string) => api<void>(base(hid), { method: 'DELETE', json: { confirmName } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['households'] }),
  });
}

export function useTransferOwnership(hid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { newOwnerUserId: string; confirmName: string }) =>
      api<void>(`${base(hid)}/transfer-ownership`, { method: 'POST', json: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['households'] });
      void qc.invalidateQueries({ queryKey: ['members', hid] });
    },
  });
}

export const useMembers = (hid: string, enabled = true) =>
  useQuery({ queryKey: ['members', hid], enabled, queryFn: () => api<{ items: MemberDto[] }>(`${base(hid)}/members`).then((r) => r.items) });

export function useUpdateMember(hid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: Exclude<HouseholdRole, 'owner'> }) =>
      api<void>(`${base(hid)}/members/${encodeURIComponent(userId)}`, { method: 'PATCH', json: { role } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members', hid] }),
  });
}

export function useRemoveMember(hid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api<void>(`${base(hid)}/members/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
    // Waits for the household list: whoever just left must not be sent back to it.
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['members', hid] });
      return qc.invalidateQueries({ queryKey: ['households'] });
    },
  });
}

export const useInvitations = (hid: string, enabled = true) =>
  useQuery({
    queryKey: ['invitations', hid],
    enabled,
    queryFn: () => api<{ items: InvitationDto[] }>(`${base(hid)}/invitations`).then((r) => r.items),
  });

export function useCreateInvitation(hid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { role: Exclude<HouseholdRole, 'owner'>; email?: string; expiresInHours: number }) =>
      api<{ invitation: InvitationDto; emailDelivery: string }>(`${base(hid)}/invitations`, { method: 'POST', json: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['invitations', hid] }),
  });
}

export function useRevokeInvitation(hid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`${base(hid)}/invitations/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['invitations', hid] }),
  });
}

export const previewInvitation = (token: string) =>
  api<InvitationPreviewDto>('/api/v1/home-link/invitations/preview', { method: 'POST', json: { token } });
export const acceptInvitation = (token: string) =>
  api<{ householdId: string; role: HouseholdRole }>('/api/v1/home-link/invitations/accept', { method: 'POST', json: { token } });

/* ---------- Network ---------- */

export const useNetworkSummary = (hid: string, hours = 24) =>
  useQuery({
    placeholderData: sameHousehold(hid),
    queryKey: ['summary', hid, hours],
    queryFn: () => api<NetworkSummaryDto>(`${base(hid)}/network/summary?hours=${hours}`),
    refetchInterval: LIVE,
  });

export const useIncidents = (hid: string) =>
  usePaged<IncidentDto>(['incidents', hid], `${base(hid)}/incidents?limit=25`, { refetchInterval: LIVE });

export const useTroubleshoot = (hid: string) =>
  useQuery({
    queryKey: ['troubleshoot', hid],
    queryFn: () =>
      api<{ report: TroubleshootReport; ai: { available: boolean; provider: string; reason: string | null } }>(`${base(hid)}/troubleshoot`),
    refetchInterval: 60_000,
  });

export const useDevice = (hid: string, deviceId: string) =>
  useQuery({
    queryKey: ['device', hid, deviceId],
    queryFn: () => api<{ device: DeviceDto; events: DeviceEventDto[] }>(`${base(hid)}/devices/${encodeURIComponent(deviceId)}`),
    refetchInterval: LIVE,
  });

export function useRenameGateway(hid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api<GatewayDto>(`${base(hid)}/gateways/${encodeURIComponent(id)}`, { method: 'PATCH', json: { name } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['gateways', hid] }),
  });
}

/* ---------- Commands ---------- */

export const useCommands = (hid: string, gatewayId?: string) =>
  usePaged<CommandDto>(
    ['commands', hid, gatewayId ?? 'all'],
    `${base(hid)}/commands?limit=25${gatewayId ? `&gatewayId=${encodeURIComponent(gatewayId)}` : ''}`,
    // Poll faster while something is in flight.
    { refetchInterval: (items) => (items.some((c) => c.status === 'queued' || c.status === 'delivered') ? 3000 : LIVE) },
  );

export function useQueueCommand(hid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ gatewayId, type, params, confirm }: { gatewayId: string; type: CommandType; params: Record<string, unknown>; confirm?: boolean }) =>
      api<CommandDto>(`${base(hid)}/gateways/${encodeURIComponent(gatewayId)}/commands`, {
        method: 'POST',
        json: { type, params, ...(confirm ? { confirm: true } : {}) },
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['commands', hid] }),
  });
}

export function useCancelCommand(hid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<CommandDto>(`${base(hid)}/commands/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['commands', hid] }),
  });
}

/* ---------- Notifications ---------- */

export const useNotifications = (householdId?: string, unreadOnly = false) =>
  usePaged<NotificationDto, Page<NotificationDto> & { unread: number }>(
    ['notifications', householdId ?? 'all', unreadOnly],
    `/api/v1/home-link/notifications?limit=30${householdId ? `&householdId=${encodeURIComponent(householdId)}` : ''}${unreadOnly ? '&unread=true' : ''}`,
    { refetchInterval: 60_000 },
  );

export function useMarkNotificationRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<NotificationDto>(`/api/v1/home-link/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
}

export function useMarkAllRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (householdId?: string) =>
      api<{ updated: number }>('/api/v1/home-link/notifications/read-all', { method: 'POST', json: householdId ? { householdId } : {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
}

export const useNotificationPrefs = (hid: string) =>
  useQuery({ queryKey: ['notification-prefs', hid], queryFn: () => api<NotificationPreferences>(`${base(hid)}/notification-preferences`) });

export function useSaveNotificationPrefs(hid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: NotificationPreferences) => api<NotificationPreferences>(`${base(hid)}/notification-preferences`, { method: 'PUT', json: p }),
    onSuccess: (data) => qc.setQueryData(['notification-prefs', hid], data),
  });
}

/* ---------- Account ---------- */

export const useSessions = () =>
  useQuery({ queryKey: ['sessions'], queryFn: () => api<{ items: SessionDto[] }>('/api/v1/auth/sessions').then((r) => r.items) });

export function useRevokeSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/api/v1/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sessions'] }),
  });
}

/* ---------- Platform administration ---------- */

export interface AdminOverview {
  generatedAt: string;
  counts: Record<string, number>;
  system: { database: string; uptimeSec: number; nodeVersion: string; rssMb: number; heapUsedMb: number };
  metrics: Record<string, number | string>;
  jobs: { name: string; intervalSec: number; running: boolean; lastFinishedAt: string | null; lastError: string | null; lastDurationMs: number | null; runs: number; failures: number }[];
  config: Record<string, string | number | boolean | null>;
}
export interface AdminAuditItem {
  id: string;
  at: string;
  actorType: string;
  actorLabel: string;
  action: string;
  outcome: string;
  householdId: string | null;
  metadata: Record<string, unknown>;
  requestId: string | null;
}

export const useAdminOverview = (enabled: boolean) =>
  useQuery({ queryKey: ['admin', 'overview'], enabled, queryFn: () => api<AdminOverview>('/api/v1/admin/overview'), refetchInterval: 30_000 });
export const useAdminUsers = (q: string, enabled: boolean) =>
  usePaged<AdminUserDto>(['admin', 'users', q], `/api/v1/admin/users?limit=50${q ? `&q=${encodeURIComponent(q)}` : ''}`, { enabled });
export const useAdminHouseholds = (enabled: boolean) =>
  usePaged<AdminHouseholdDto>(['admin', 'households'], '/api/v1/admin/households?limit=50', { enabled });
export const useAdminGateways = (enabled: boolean) =>
  usePaged<AdminGatewayDto, Page<AdminGatewayDto> & { versions: { version: string | null; count: number }[] }>(
    ['admin', 'gateways'],
    '/api/v1/admin/gateways?limit=50',
    { enabled },
  );
export const useAdminAudit = (category: 'security' | 'admin' | 'all', enabled: boolean) =>
  usePaged<AdminAuditItem>(['admin', 'audit', category], `/api/v1/admin/audit?limit=50&category=${category}`, { enabled });
export function useAdminSetUserStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status, reason }: { id: string; status: 'active' | 'disabled'; reason: string }) =>
      api<{ id: string; status: string }>(`/api/v1/admin/users/${encodeURIComponent(id)}`, { method: 'PATCH', json: { status, reason } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'users'] }),
  });
}
export function useAdminRunJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api<unknown>(`/api/v1/admin/jobs/${encodeURIComponent(name)}/run`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'overview'] }),
  });
}

export type { UserDto };
