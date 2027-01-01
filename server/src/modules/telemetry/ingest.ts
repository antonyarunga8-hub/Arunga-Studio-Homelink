import type { Request } from 'express';
import type { AnyBulkWriteOperation, Types } from 'mongoose';
import type { Telemetry } from '@homelink/contracts';
import { hmacHex } from '../../lib/crypto';
import { audit } from '../audit/audit';
import { Gateway } from '../gateways/gateway.models';
import { backfillOutage, evaluateTelemetry, markGatewaySeen } from '../monitoring/incidents';
import { notify } from '../notifications/notifications';
import { DeviceEvent, NetworkDevice, TelemetrySnapshot } from './telemetry.models';

/** Bounds storage per gateway: randomised MAC addresses can add devices without end. */
export const MAX_DEVICES_PER_GATEWAY = 2000;

/** Agents report every minute. A burst beyond this many in the surrounding two minutes adds nothing to history. */
export const MAX_SNAPSHOTS_PER_WINDOW = 10;
const SNAPSHOT_WINDOW_MS = 60_000;
/** Bounds the connection history one household can create in a day. */
export const MAX_DEVICE_EVENTS_PER_DAY = 5000;

let pepper = '';
export function configureDevicePepper(value: string) {
  pepper = value;
}
export function deviceMacKey(mac: string) {
  return hmacHex(pepper, mac);
}

/**
 * Persists one validated telemetry report:
 *  1. Stores an aggregated snapshot (no device identifiers in snapshots).
 *  2. Upserts the live device inventory for this gateway and records
 *     discovered / online / offline transitions as device events.
 *  3. Marks this gateway's devices that were not reported as offline.
 *  4. Updates gateway last-seen, evaluates incidents and sends notifications.
 *
 * Buffered reports (replayed after an outage) are stored with their original
 * `observedAt`. Only the newest report changes live device state; older ones
 * rebuild the internet outages the gateway could not report at the time.
 */
export async function ingestTelemetry(req: Request, t: Telemetry) {
  const gateway = req.gateway!;
  const observedAt = new Date(t.observedAt);
  const receivedAt = new Date();
  const devicesAvailable = t.devices.available !== false;
  const online = t.devices.items.filter((d) => d.online).length;

  // Keyed on the measurement time: an agent that lost our answer sends the same report again.
  const snapshot = {
    householdId: gateway.householdId,
    receivedAt,
    gateway: t.gateway,
    internet: {
      reachable: t.internet.reachable,
      dns: t.internet.dns,
      probes: t.internet.probes,
      packetLossPct: t.internet.packetLossPct,
      medianLatencyMs: t.internet.medianLatencyMs,
    },
    ...(devicesAvailable ? { deviceCount: t.devices.items.length, onlineDeviceCount: online } : {}),
    devicesAvailable,
    devicesSource: t.devices.source,
  };
  const nearby = await TelemetrySnapshot.countDocuments({
    gatewayId: gateway.id,
    observedAt: { $gt: new Date(observedAt.getTime() - SNAPSHOT_WINDOW_MS), $lt: new Date(observedAt.getTime() + SNAPSHOT_WINDOW_MS) },
  }).limit(MAX_SNAPSHOTS_PER_WINDOW);
  if (nearby < MAX_SNAPSHOTS_PER_WINDOW) await TelemetrySnapshot.updateOne({ gatewayId: gateway.id, observedAt }, { $setOnInsert: snapshot }, { upsert: true });

  const gw = await Gateway.findById(gateway.id).select('lastTelemetryAt').lean();
  const last = gw?.lastTelemetryAt;
  // A previous report "from the future" means the gateway's clock has since been corrected.
  const isNewest = !last || observedAt.getTime() >= last.getTime() - 1000 || last > receivedAt;
  const ref = { id: gateway.id, householdId: gateway.householdId, name: gateway.name };
  await markGatewaySeen(ref, receivedAt);

  let discovered = 0;
  const byMac = new Map(t.devices.items.map((d) => [d.mac, d]));
  if (isNewest) {
    if (devicesAvailable) discovered = await applyInventory(gateway, t, byMac, observedAt);
    await evaluateTelemetry(ref, {
      observedAt,
      reachable: t.internet.reachable,
      dnsOk: t.internet.dns.ok,
      medianLatencyMs: t.internet.medianLatencyMs,
      packetLossPct: t.internet.packetLossPct,
    });
  } else {
    await backfillOutage(ref, observedAt, t.internet.reachable);
  }

  await Gateway.updateOne(
    { _id: gateway.id, revokedAt: null },
    {
      lastSeenAt: receivedAt,
      ...(isNewest ? { lastTelemetryAt: observedAt } : {}),
      ...(isNewest && devicesAvailable ? { lastInventoryAt: observedAt } : {}),
      ...(t.gateway.uptimeSec !== undefined && isNewest ? { lastUptimeSec: t.gateway.uptimeSec } : {}),
    },
  );

  return { devices: byMac.size, discovered, applied: isNewest };
}

async function applyInventory(
  gateway: NonNullable<Request['gateway']>,
  t: Telemetry,
  byMac: Map<string, Telemetry['devices']['items'][number]>,
  observedAt: Date,
) {
  const keyByMac = new Map([...byMac.keys()].map((mac) => [mac, deviceMacKey(mac)]));
  const before = await NetworkDevice.find({ gatewayId: gateway.id })
    .select('_id macKey online label hostname')
    .lean();
  const beforeByKey = new Map(before.map((d) => [d.macKey, d]));

  let room = MAX_DEVICES_PER_GATEWAY - before.length;
  for (const mac of [...byMac.keys()]) {
    if (!beforeByKey.has(keyByMac.get(mac)!) && room-- <= 0) byMac.delete(mac);
  }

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
        filter: { gatewayId: gateway.id, macKey: keyByMac.get(d.mac) },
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
  const reportedKeys = [...keyByMac.values()];
  await NetworkDevice.updateMany({ gatewayId: gateway.id, macKey: { $nin: reportedKeys }, online: true }, { online: false });

  // Transitions → device events and notifications.
  const after = await NetworkDevice.find({ gatewayId: gateway.id }).select('_id macKey online label hostname restricted').lean();
  const events: Array<{ householdId: Types.ObjectId; gatewayId: Types.ObjectId; deviceId: Types.ObjectId; type: string; at: Date }> = [];
  const newDevices: typeof after = [];
  const wentOfflineLabelled: typeof after = [];
  for (const d of after) {
    const prev = beforeByKey.get(d.macKey);
    const base = { householdId: gateway.householdId, gatewayId: gateway.id, deviceId: d._id, at: observedAt };
    if (!prev) {
      events.push({ ...base, type: 'discovered' });
      newDevices.push(d);
    } else if (!prev.online && d.online) {
      events.push({ ...base, type: 'online' });
    } else if (prev.online && !d.online) {
      events.push({ ...base, type: 'offline' });
      if (d.label) wentOfflineLabelled.push(d);
    }
  }
  if (events.length) {
    const today = await DeviceEvent.countDocuments({ householdId: gateway.householdId, at: { $gte: new Date(Date.now() - 86400_000) } }).limit(MAX_DEVICE_EVENTS_PER_DAY);
    const kept = events.slice(0, Math.max(0, MAX_DEVICE_EVENTS_PER_DAY - today));
    if (kept.length) await DeviceEvent.insertMany(kept, { ordered: false });
  }

  if (discovered > 0) {
    await audit(null, {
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
    // The very first report of a gateway discovers everything; summarise it instead of one alert per device.
    const firstReport = before.length === 0;
    if (firstReport) {
      await notify({
        householdId: gateway.householdId,
        type: 'device.new',
        title: discovered === 1 ? '1 device found' : `${discovered} devices found`,
        body: `${gateway.name} reported its first device list${t.devices.source === 'simulated' ? ' (simulated development data)' : ''}.`,
        link: `/h/${gateway.householdId}/devices`,
        dedupeKey: `devices:first:${gateway.id}`,
      });
    } else {
      for (const d of newDevices.slice(0, 10)) {
        await notify({
          householdId: gateway.householdId,
          type: 'device.new',
          title: 'New device on your network',
          body: `${d.hostname || 'A device without a name'} connected through ${gateway.name}${t.devices.source === 'simulated' ? ' (simulated)' : ''}.`,
          link: `/h/${gateway.householdId}/devices/${d._id}`,
          dedupeKey: `device:new:${d._id}`,
        });
      }
    }
  }
  for (const d of wentOfflineLabelled.slice(0, 10)) {
    await notify({
      householdId: gateway.householdId,
      type: 'device.offline',
      // The title names the device, so a private one is announced only to roles that can see it.
      permission: d.restricted ? 'devices.read_identifiers' : undefined,
      title: `${d.label} went offline`,
      body: `${d.label} stopped appearing on ${gateway.name}.`,
      link: `/h/${gateway.householdId}/devices/${d._id}`,
      dedupeKey: `device:offline:${d._id}:${observedAt.getTime()}`,
    });
  }
  return discovered;
}
