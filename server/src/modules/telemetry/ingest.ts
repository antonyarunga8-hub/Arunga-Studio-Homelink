import type { Request } from 'express';
import type { AnyBulkWriteOperation } from 'mongoose';
import type { Telemetry } from '@homelink/contracts';
import { hmacHex } from '../../lib/crypto';
import { audit } from '../audit/audit';
import { Gateway } from '../gateways/gateway.models';
import { NetworkDevice, TelemetrySnapshot } from './telemetry.models';

let pepper = '';
export function configureDevicePepper(value: string) {
  pepper = value;
}

/**
 * Persists one validated telemetry report:
 *  1. Stores an aggregated snapshot (no device identifiers in snapshots).
 *  2. Upserts the live device inventory for this gateway.
 *  3. Marks this gateway's devices that were not reported as offline.
 *  4. Updates gateway last-seen and records newly discovered devices in the audit log.
 */
export async function ingestTelemetry(req: Request, t: Telemetry) {
  const gateway = req.gateway!;
  const observedAt = new Date(t.observedAt);
  const receivedAt = new Date();
  const online = t.devices.items.filter((d) => d.online).length;

  await TelemetrySnapshot.create({
    householdId: gateway.householdId,
    gatewayId: gateway.id,
    observedAt,
    receivedAt,
    gateway: t.gateway,
    internet: {
      reachable: t.internet.reachable,
      dns: t.internet.dns,
      probes: t.internet.probes,
      packetLossPct: t.internet.packetLossPct,
      medianLatencyMs: t.internet.medianLatencyMs,
    },
    deviceCount: t.devices.items.length,
    onlineDeviceCount: online,
    devicesSource: t.devices.source,
  });

  // De-duplicate by MAC within the report (last entry wins).
  const byMac = new Map(t.devices.items.map((d) => [d.mac, d]));
  const ops: AnyBulkWriteOperation[] = [...byMac.values()].map((d) => {
    const set: Record<string, unknown> = {
      mac: d.mac,
      connection: d.connection,
      online: d.online,
      source: t.devices.source,
      householdId: gateway.householdId,
    };
    const unset: Record<string, ''> = {};
    for (const key of ['ipv4', 'hostname', 'band', 'signalDbm'] as const) {
      if (d[key] !== undefined) set[key] = d[key];
      else if (key === 'band' || key === 'signalDbm') unset[key] = '';
    }
    const setOnInsert: Record<string, unknown> = { firstSeenAt: observedAt, category: 'unknown', categorySource: 'unclassified' };
    if (d.online) set.lastSeenAt = observedAt;
    else setOnInsert.lastSeenAt = observedAt;
    return {
      updateOne: {
        filter: { gatewayId: gateway.id, macKey: hmacHex(pepper, d.mac) },
        update: { $set: set, $setOnInsert: setOnInsert, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
        upsert: true,
      },
    };
  });

  let discovered = 0;
  if (ops.length) {
    const result = await NetworkDevice.bulkWrite(ops, { ordered: false });
    discovered = result.upsertedCount;
  }
  const reportedKeys = [...byMac.keys()].map((mac) => hmacHex(pepper, mac));
  await NetworkDevice.updateMany(
    { gatewayId: gateway.id, macKey: { $nin: reportedKeys }, online: true },
    { online: false },
  );

  await Gateway.updateOne(
    { _id: gateway.id, revokedAt: null },
    {
      lastSeenAt: receivedAt,
      lastTelemetryAt: receivedAt,
      ...(t.gateway.uptimeSec !== undefined ? { lastUptimeSec: t.gateway.uptimeSec } : {}),
    },
  );

  if (discovered > 0) {
    await audit(req, {
      householdId: gateway.householdId,
      actorType: 'gateway',
      actorId: gateway.id,
      actorLabel: gateway.name,
      action: 'device.discovered',
      targetType: 'gateway',
      targetId: String(gateway.id),
      outcome: 'success',
      metadata: { count: discovered, source: t.devices.source },
    });
  }

  return { devices: byMac.size, discovered };
}
