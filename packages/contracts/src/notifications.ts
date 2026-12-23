import { z } from 'zod';

export const NOTIFICATION_SEVERITIES = ['info', 'warning', 'critical'] as const;
export type NotificationSeverity = (typeof NOTIFICATION_SEVERITIES)[number];

export const SEVERITY_RANK: Record<NotificationSeverity, number> = { info: 0, warning: 1, critical: 2 };

/**
 * Every notification type, its default severity and the household permission
 * a member needs to receive it. Alert types that represent a condition
 * (outage, degradation) are raised once when the condition starts and once
 * when it clears; repeats inside the cooldown are suppressed.
 */
export const NOTIFICATION_TYPES = {
  'gateway.offline': { label: 'Gateway offline', severity: 'critical', permission: 'gateways.read' },
  'gateway.recovered': { label: 'Gateway back online', severity: 'info', permission: 'gateways.read' },
  'internet.outage': { label: 'Internet outage', severity: 'critical', permission: 'network.read' },
  'internet.recovered': { label: 'Internet restored', severity: 'info', permission: 'network.read' },
  'dns.failure': { label: 'DNS failure', severity: 'warning', permission: 'network.read' },
  'latency.degraded': { label: 'High latency', severity: 'warning', permission: 'network.read' },
  'packet_loss.high': { label: 'Packet loss', severity: 'warning', permission: 'network.read' },
  'device.new': { label: 'New device detected', severity: 'info', permission: 'devices.read' },
  'device.offline': { label: 'Labelled device offline', severity: 'info', permission: 'devices.read' },
  'security.gateway': { label: 'Gateway security event', severity: 'warning', permission: 'gateways.read' },
  'command.completed': { label: 'Command finished', severity: 'info', permission: 'gateways.read' },
  'gateway.update_available': { label: 'Agent update available', severity: 'info', permission: 'gateways.manage' },
  'member.changed': { label: 'Household membership changed', severity: 'info', permission: 'members.read' },
} as const satisfies Record<string, { label: string; severity: NotificationSeverity; permission: string }>;

export type NotificationType = keyof typeof NOTIFICATION_TYPES;
export const NOTIFICATION_TYPE_IDS = Object.keys(NOTIFICATION_TYPES) as NotificationType[];

/** Thresholds that raise network alerts. Documented in docs/NOTIFICATIONS.md. */
export const ALERT_THRESHOLDS = {
  latencyDegradedMs: 250,
  packetLossHighPct: 20,
  gatewayOfflineAfterSec: 5 * 60,
  /** Minimum time between two notifications for the same condition on the same gateway. */
  cooldownSec: 30 * 60,
} as const;

export const notificationPreferencesSchema = z
  .object({
    minSeverity: z.enum(NOTIFICATION_SEVERITIES).default('info'),
    mutedTypes: z
      .array(z.enum(NOTIFICATION_TYPE_IDS as [NotificationType, ...NotificationType[]]))
      .max(NOTIFICATION_TYPE_IDS.length)
      .default([]),
  })
  .strict();
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;

export interface NotificationDto {
  id: string;
  householdId: string;
  type: NotificationType;
  severity: NotificationSeverity;
  title: string;
  body: string;
  createdAt: string;
  readAt: string | null;
  link: string | null;
}
