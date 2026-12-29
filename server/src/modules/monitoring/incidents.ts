import { Schema, model, type Types } from 'mongoose';
import { ALERT_THRESHOLDS, type NotificationType } from '@homelink/contracts';
import { logger } from '../../infrastructure/logger';
import { audit } from '../audit/audit';
import { Gateway } from '../gateways/gateway.models';
import { notify } from '../notifications/notifications';
import { TelemetrySnapshot } from '../telemetry/telemetry.models';

export const INCIDENT_KINDS = ['gateway_offline', 'internet_outage', 'dns_failure', 'latency_degraded', 'packet_loss'] as const;
export type IncidentKind = (typeof INCIDENT_KINDS)[number];

/**
 * A connectivity incident: a period during which a condition held for one
 * gateway. Opened on the first report showing the condition, closed on the
 * first report without it. `open: true` exists only while it is open, so the
 * partial unique index allows at most one open incident per gateway and kind.
 */
const incidentSchema = new Schema({
  householdId: { type: Schema.Types.ObjectId, required: true },
  gatewayId: { type: Schema.Types.ObjectId, required: true },
  kind: { type: String, enum: INCIDENT_KINDS, required: true },
  startedAt: { type: Date, required: true },
  endedAt: { type: Date },
  open: { type: Boolean },
  /** Worst value seen (latency ms or loss %), where meaningful. */
  peakValue: { type: Number },
  notified: { type: Boolean, default: false },
});
incidentSchema.index({ gatewayId: 1, kind: 1 }, { unique: true, partialFilterExpression: { open: true } });
incidentSchema.index({ householdId: 1, startedAt: -1 });
incidentSchema.index({ gatewayId: 1, kind: 1, endedAt: -1 });
// Incident history is kept for 180 days after it ends. An open incident has no end and never expires.
incidentSchema.index({ endedAt: 1 }, { expireAfterSeconds: 180 * 86400 });

export const Incident = model('Incident', incidentSchema, 'incidents');

const OPEN_NOTIFICATION: Record<IncidentKind, { type: NotificationType; title: string }> = {
  gateway_offline: { type: 'gateway.offline', title: 'Gateway offline' },
  internet_outage: { type: 'internet.outage', title: 'Internet outage detected' },
  dns_failure: { type: 'dns.failure', title: 'Name lookups (DNS) are failing' },
  latency_degraded: { type: 'latency.degraded', title: 'Internet responses are slow' },
  packet_loss: { type: 'packet_loss.high', title: 'Internet test connections are failing' },
};

interface GatewayRef {
  id: Types.ObjectId;
  householdId: Types.ObjectId;
  name: string;
}

async function openIncident(g: GatewayRef, kind: IncidentKind, at: Date, value: number | undefined, body: string) {
  const existing = await Incident.findOne({ gatewayId: g.id, kind, open: true });
  if (existing) {
    if (value !== undefined && (existing.peakValue ?? -Infinity) < value) {
      await Incident.updateOne({ _id: existing._id }, { peakValue: value });
    }
    return;
  }
  let incident;
  try {
    incident = await Incident.create({ householdId: g.householdId, gatewayId: g.id, kind, startedAt: at, open: true, peakValue: value });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return; // opened concurrently
    throw err;
  }
  // Cooldown: if the same condition cleared only recently, record it but do not notify again.
  const recent = await Incident.exists({
    gatewayId: g.id,
    kind,
    endedAt: { $gte: new Date(at.getTime() - ALERT_THRESHOLDS.cooldownSec * 1000) },
    notified: true,
  });
  if (recent) return;
  const n = OPEN_NOTIFICATION[kind];
  await notify({
    householdId: g.householdId,
    type: n.type,
    title: n.title,
    body: `${g.name}: ${body}`,
    link: `/h/${g.householdId}/network`,
    dedupeKey: `incident:${incident._id}:open`,
  });
  await Incident.updateOne({ _id: incident._id }, { notified: true });
}

async function closeIncident(g: GatewayRef, kind: IncidentKind, at: Date) {
  const incident = await Incident.findOneAndUpdate(
    { gatewayId: g.id, kind, open: true },
    { endedAt: at, $unset: { open: '' } },
    { returnDocument: 'after' },
  );
  if (!incident || !incident.notified) return;
  const minutes = Math.max(1, Math.round((at.getTime() - incident.startedAt.getTime()) / 60_000));
  if (kind === 'internet_outage') {
    await notify({
      householdId: g.householdId,
      type: 'internet.recovered',
      title: 'Internet restored',
      body: `${g.name}: the internet was unreachable for about ${minutes} min.`,
      link: `/h/${g.householdId}/network`,
      dedupeKey: `incident:${incident._id}:close`,
    });
  } else if (kind === 'gateway_offline') {
    await notify({
      householdId: g.householdId,
      type: 'gateway.recovered',
      title: 'Gateway back online',
      body: `${g.name} is reporting again after about ${minutes} min.`,
      link: `/h/${g.householdId}/gateways`,
      dedupeKey: `incident:${incident._id}:close`,
    });
  }
}

/** Evaluates one telemetry report and opens/closes network incidents. Never throws. */
export async function evaluateTelemetry(
  g: GatewayRef,
  t: { observedAt: Date; reachable: boolean; dnsOk: boolean; medianLatencyMs?: number | null; packetLossPct: number },
) {
  try {
    const at = t.observedAt;
    const conditions: Array<[IncidentKind, boolean, number | undefined, string]> = [
      ['internet_outage', !t.reachable, undefined, 'none of the internet test connections succeeded.'],
      ['dns_failure', t.reachable && !t.dnsOk, undefined, 'the internet is reachable but name lookups failed.'],
      [
        'latency_degraded',
        t.reachable && (t.medianLatencyMs ?? 0) > ALERT_THRESHOLDS.latencyDegradedMs,
        t.medianLatencyMs ?? undefined,
        `median connection time ${Math.round(t.medianLatencyMs ?? 0)} ms (alert threshold ${ALERT_THRESHOLDS.latencyDegradedMs} ms).`,
      ],
      [
        'packet_loss',
        t.reachable && t.packetLossPct >= ALERT_THRESHOLDS.packetLossHighPct,
        t.packetLossPct,
        `${Math.round(t.packetLossPct)}% of test connections failed.`,
      ],
    ];
    for (const [kind, active, value, body] of conditions) {
      if (active) await openIncident(g, kind, at, value, body);
      else await closeIncident(g, kind, at);
    }
  } catch (err) {
    logger.error({ err, gatewayId: String(g.id) }, 'incident evaluation failed');
  }
}

/**
 * Rebuilds internet outages from reports a gateway saved while it could not
 * reach Home Link. During an outage nothing arrives, and the first live report
 * afterwards says "reachable", so without this step the outage would exist only
 * in the telemetry history.
 *
 * An outage is a run of unreachable reports, ended by the next reachable one.
 * Each older report re-derives the run around it from the stored snapshots, so
 * the result does not depend on arrival order or on repeated delivery. Other
 * conditions (DNS, latency, loss) do not stop reporting and need no rebuild.
 */
export async function backfillOutage(g: GatewayRef, at: Date, reachable: boolean) {
  try {
    if (!reachable) return await rebuildOutageAround(g, at);
    // A reachable report inside a known outage splits it: it ended here, and may have resumed later.
    const split = await Incident.findOne({ gatewayId: g.id, kind: 'internet_outage', startedAt: { $lt: at }, endedAt: { $gt: at } }).lean();
    if (!split) return;
    await Incident.updateOne({ _id: split._id }, { endedAt: at });
    const resumed = await TelemetrySnapshot.findOne({ gatewayId: g.id, observedAt: { $gt: at, $lt: split.endedAt! }, 'internet.reachable': false })
      .sort({ observedAt: 1 })
      .select('observedAt')
      .lean();
    if (resumed) await rebuildOutageAround(g, resumed.observedAt);
  } catch (err) {
    logger.error({ err, gatewayId: String(g.id) }, 'outage backfill failed');
  }
}

async function rebuildOutageAround(g: GatewayRef, at: Date) {
  const near = (observedAt: Record<string, Date>, reachable: boolean, dir: 1 | -1) =>
    TelemetrySnapshot.findOne({ gatewayId: g.id, observedAt, 'internet.reachable': reachable }).sort({ observedAt: dir }).select('observedAt').lean();
  const before = await near({ $lt: at }, true, -1);
  const after = await near({ $gt: at }, true, 1);
  if (!after) return; // still unreachable at the newest report; live evaluation owns it
  const first = await near({ $gt: before?.observedAt ?? new Date(0), $lte: at }, false, 1);
  const startedAt = first?.observedAt ?? at;
  const endedAt = after.observedAt;

  const known = await Incident.findOne({
    gatewayId: g.id,
    kind: 'internet_outage',
    startedAt: { $lt: endedAt },
    $or: [{ open: true }, { endedAt: { $gt: startedAt } }],
  }).lean();
  if (known) {
    await Incident.updateOne({ _id: known._id }, { startedAt: startedAt < known.startedAt ? startedAt : known.startedAt, endedAt, $unset: { open: '' } });
    return;
  }
  const incident = await Incident.create({ householdId: g.householdId, gatewayId: g.id, kind: 'internet_outage', startedAt, endedAt });
  const cooldown = ALERT_THRESHOLDS.cooldownSec * 1000;
  const recent = await Incident.exists({
    gatewayId: g.id,
    kind: 'internet_outage',
    notified: true,
    endedAt: { $gte: new Date(startedAt.getTime() - cooldown) },
    startedAt: { $lte: new Date(endedAt.getTime() + cooldown) },
  });
  if (recent) return;
  await Incident.updateOne({ _id: incident._id }, { notified: true });
  await notify({
    householdId: g.householdId,
    type: 'internet.recovered',
    title: 'Internet was down earlier',
    // No duration: later saved reports may still correct it. The Network page shows the final times.
    body: `${g.name} could not reach the internet for a while and has now sent its saved measurements.`,
    link: `/h/${g.householdId}/network`,
    dedupeKey: `incident:${incident._id}:backfill`,
  });
}

/** Called whenever a gateway contacts the server. Closes an open offline incident. */
export async function markGatewaySeen(g: GatewayRef, at = new Date()) {
  try {
    await closeIncident(g, 'gateway_offline', at);
  } catch (err) {
    logger.error({ err }, 'gateway recovery evaluation failed');
  }
}

/** Background job: opens offline incidents for gateways that stopped reporting. */
export async function sweepOfflineGateways(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - ALERT_THRESHOLDS.gatewayOfflineAfterSec * 1000);
  // Known-offline gateways are left out here, or a crowd of them would fill the batch.
  const known = await Incident.distinct('gatewayId', { kind: 'gateway_offline', open: true });
  const gateways = await Gateway.find({ _id: { $nin: known }, revokedAt: null, lastSeenAt: { $lt: cutoff } })
    .select('_id householdId name lastSeenAt')
    .limit(1000)
    .lean();
  let opened = 0;
  for (const g of gateways) {
    const ref = { id: g._id, householdId: g.householdId, name: g.name };
    await openIncident(ref, 'gateway_offline', g.lastSeenAt!, undefined, 'no contact for over 5 minutes. It may be powered off or disconnected.');
    await audit(null, {
      householdId: g.householdId,
      actorType: 'system',
      actorLabel: 'monitor',
      action: 'gateway.offline_detected',
      targetType: 'gateway',
      targetId: String(g._id),
      outcome: 'success',
    });
    opened++;
  }
  return opened;
}
