import { z } from 'zod';
import type { GatewayCapability } from './gateway';
import type { Permission } from './rbac';

/**
 * Gateway command allowlist (protocol HL1, capability `commands.v1`).
 *
 * This table is the ONLY way a user can ask a gateway to do something. There
 * is no free-form command, shell or script channel. The server checks the
 * permission, the gateway's reported capability and the parameter schema
 * before queuing; the agent re-validates the type and parameters against its
 * own compiled-in allowlist before executing.
 */

/** Fixed TCP endpoints the agent may test. Users cannot supply hosts or ports. */
export const TCP_PROBE_TARGETS = ['1.1.1.1:443', '8.8.8.8:443', '9.9.9.9:443'] as const;

/** A DNS name to resolve: letters, digits, hyphens and dots only; no IP literals, no wildcards. */
export const dnsNameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(253)
  .regex(/^(?=.*[a-z])([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, 'Enter a domain name such as example.com');

export const DIAGNOSTIC_CHECKS = ['gateway', 'dns', 'internet', 'latency'] as const;
export type DiagnosticCheck = (typeof DIAGNOSTIC_CHECKS)[number];

const emptyParams = z.object({}).strict();

export const COMMAND_DEFINITIONS = {
  'diagnostics.run': {
    label: 'Run network diagnostics',
    permission: 'diagnostics.run',
    capability: 'diagnostics.connectivity',
    disruptive: false,
    timeoutSec: 60,
    params: z
      .object({
        checks: z.array(z.enum(DIAGNOSTIC_CHECKS)).min(1).max(DIAGNOSTIC_CHECKS.length),
        dnsName: dnsNameSchema.optional(),
      })
      .strict(),
  },
  'inventory.refresh': {
    label: 'Refresh device inventory',
    permission: 'commands.run',
    capability: 'devices.read',
    disruptive: false,
    timeoutSec: 60,
    params: emptyParams,
  },
  'status.refresh': {
    label: 'Refresh gateway status',
    permission: 'commands.run',
    capability: 'network.read',
    disruptive: false,
    timeoutSec: 30,
    params: emptyParams,
  },
  'agent.version': {
    label: 'Report agent version',
    permission: 'commands.run',
    capability: 'commands.v1',
    disruptive: false,
    timeoutSec: 30,
    params: emptyParams,
  },
  'config.refresh': {
    label: 'Reload gateway configuration',
    permission: 'commands.run',
    capability: 'commands.v1',
    disruptive: false,
    timeoutSec: 30,
    params: emptyParams,
  },
  'agent.restart': {
    label: 'Restart monitoring agent',
    permission: 'commands.run_disruptive',
    capability: 'agent.restart',
    /** Briefly interrupts monitoring (not the household network). Requires confirmation. */
    disruptive: true,
    timeoutSec: 90,
    params: emptyParams,
  },
} as const satisfies Record<
  string,
  {
    label: string;
    permission: Permission;
    capability: GatewayCapability;
    disruptive: boolean;
    timeoutSec: number;
    params: z.ZodType;
  }
>;

export type CommandType = keyof typeof COMMAND_DEFINITIONS;
export const COMMAND_TYPES = Object.keys(COMMAND_DEFINITIONS) as CommandType[];

/** Commands not picked up within this window expire without running. */
export const COMMAND_DELIVERY_WINDOW_SEC = 10 * 60;

export const COMMAND_STATUSES = [
  'queued',
  'delivered',
  'succeeded',
  'failed',
  'rejected',
  'expired',
  'timed_out',
  'cancelled',
] as const;
export type CommandStatus = (typeof COMMAND_STATUSES)[number];
export const TERMINAL_COMMAND_STATUSES: readonly CommandStatus[] = [
  'succeeded',
  'failed',
  'rejected',
  'expired',
  'timed_out',
  'cancelled',
];

export const createCommandSchema = z
  .object({
    type: z.enum(COMMAND_TYPES as [CommandType, ...CommandType[]]),
    params: z.record(z.string(), z.unknown()).default({}),
    /** Must be true for disruptive commands; the UI asks the user first. */
    confirm: z.boolean().optional(),
  })
  .strict();
export type CreateCommandInput = z.infer<typeof createCommandSchema>;

/* ---------- Results (gateway → server) ---------- */

export const diagnosticCheckResultSchema = z
  .object({
    check: z.enum(DIAGNOSTIC_CHECKS),
    /** `unsupported` when this gateway type cannot perform the check. */
    outcome: z.enum(['pass', 'fail', 'unsupported']),
    target: z.string().max(253).optional(),
    latencyMs: z.number().min(0).max(60_000).optional(),
    packetLossPct: z.number().min(0).max(100).optional(),
    detail: z.string().max(300),
    measuredAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type DiagnosticCheckResult = z.infer<typeof diagnosticCheckResultSchema>;

export const diagnosticsResultSchema = z
  .object({ checks: z.array(diagnosticCheckResultSchema).min(1).max(DIAGNOSTIC_CHECKS.length) })
  .strict();

const versionResultSchema = z
  .object({ agentVersion: z.string().max(32), platform: z.string().max(120), goVersion: z.string().max(32).optional() })
  .strict();
const acceptedResultSchema = z.object({ message: z.string().max(300) }).strict();

export const COMMAND_RESULT_SCHEMAS: Record<CommandType, z.ZodType> = {
  'diagnostics.run': diagnosticsResultSchema,
  'inventory.refresh': z.object({ devices: z.number().int().min(0).max(512), message: z.string().max(300) }).strict(),
  'status.refresh': acceptedResultSchema,
  'agent.version': versionResultSchema,
  'config.refresh': acceptedResultSchema,
  'agent.restart': acceptedResultSchema,
};

export const commandResultSchema = z
  .object({
    status: z.enum(['succeeded', 'failed', 'rejected']),
    result: z.record(z.string(), z.unknown()).optional(),
    error: z.string().max(300).optional(),
  })
  .strict();
export type CommandResultInput = z.infer<typeof commandResultSchema>;

/** What the agent receives when it polls. */
export interface GatewayCommandEnvelope {
  id: string;
  type: CommandType;
  params: Record<string, unknown>;
  issuedAt: string;
  expiresAt: string;
  timeoutSec: number;
}
