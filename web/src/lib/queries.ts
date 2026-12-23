import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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

export const useTelemetry = (hid: string, hours = 24) =>
  useQuery({
    queryKey: ['telemetry', hid, hours],
    queryFn: () => api<{ items: TelemetryPointDto[] }>(`${base(hid)}/telemetry?hours=${hours}&limit=500`).then((r) => r.items),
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
  useQuery({ queryKey: ['audit', hid], enabled, queryFn: () => api<{ items: AuditEventDto[] }>(`${base(hid)}/audit?limit=100`).then((r) => r.items) });
