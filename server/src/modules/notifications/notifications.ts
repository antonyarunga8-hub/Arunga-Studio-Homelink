import { Schema, model, type Types } from 'mongoose';
import {
  NOTIFICATION_SEVERITIES,
  NOTIFICATION_TYPE_IDS,
  NOTIFICATION_TYPES,
  roleHas,
  SEVERITY_RANK,
  type HouseholdRole,
  type NotificationDto,
  type NotificationSeverity,
  type NotificationType,
  type Permission,
} from '@homelink/contracts';
import { logger } from '../../infrastructure/logger';
import { Membership } from '../households/household.models';

/**
 * In-app notifications. One document per recipient so read state is
 * per-person. `dedupeKey` + unique index makes delivery idempotent: the same
 * event can never notify the same person twice.
 *
 * Email and mobile push are NOT implemented: no provider credentials exist.
 * A channel would subscribe to `notify()` results; see docs/NOTIFICATIONS.md.
 */
const notificationSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, required: true },
  householdId: { type: Schema.Types.ObjectId, required: true },
  type: { type: String, enum: NOTIFICATION_TYPE_IDS, required: true },
  severity: { type: String, enum: NOTIFICATION_SEVERITIES, required: true },
  title: { type: String, required: true, maxlength: 120 },
  body: { type: String, required: true, maxlength: 500 },
  link: { type: String, maxlength: 200 },
  dedupeKey: { type: String, required: true, maxlength: 200 },
  createdAt: { type: Date, required: true, default: () => new Date() },
  readAt: { type: Date },
});
notificationSchema.index({ userId: 1, dedupeKey: 1 }, { unique: true });
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, readAt: 1 });
notificationSchema.index({ householdId: 1 });
// Notifications are kept for 90 days.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 86400 });

export const Notification = model('Notification', notificationSchema, 'notifications');

const preferenceSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    householdId: { type: Schema.Types.ObjectId, required: true },
    minSeverity: { type: String, enum: NOTIFICATION_SEVERITIES, default: 'info' },
    mutedTypes: [{ type: String, enum: NOTIFICATION_TYPE_IDS }],
  },
  { timestamps: true },
);
preferenceSchema.index({ userId: 1, householdId: 1 }, { unique: true });

export const NotificationPreference = model('NotificationPreference', preferenceSchema, 'notificationPreferences');

export interface NotifyInput {
  householdId: Types.ObjectId;
  type: NotificationType;
  title: string;
  body: string;
  link?: string;
  /** Stable id for this event; repeated calls with the same key are ignored. */
  dedupeKey: string;
  severity?: NotificationSeverity;
  /** A stricter permission than the type normally needs, for content fewer roles may see. */
  permission?: Permission;
  /** Restrict to these users (still subject to membership and permission). */
  recipients?: Types.ObjectId[];
}

/** Creates notifications for every eligible household member. Never throws. */
export async function notify(input: NotifyInput): Promise<number> {
  try {
    const def = NOTIFICATION_TYPES[input.type];
    const severity = input.severity ?? def.severity;
    const filter: Record<string, unknown> = { householdId: input.householdId, status: 'active' };
    if (input.recipients) filter.userId = { $in: input.recipients };
    const members = await Membership.find(filter).select('userId role').lean();
    const eligible = members.filter(
      (m) => roleHas(m.role as HouseholdRole, def.permission as Permission) && (!input.permission || roleHas(m.role as HouseholdRole, input.permission)),
    );
    if (!eligible.length) return 0;

    const prefs = await NotificationPreference.find({
      householdId: input.householdId,
      userId: { $in: eligible.map((m) => m.userId) },
    }).lean();
    const prefByUser = new Map(prefs.map((p) => [String(p.userId), p]));

    const docs = eligible
      .filter((m) => {
        const p = prefByUser.get(String(m.userId));
        if (!p) return true;
        if ((p.mutedTypes ?? []).includes(input.type)) return false;
        return SEVERITY_RANK[severity] >= SEVERITY_RANK[(p.minSeverity ?? 'info') as NotificationSeverity];
      })
      .map((m) => ({
        userId: m.userId,
        householdId: input.householdId,
        type: input.type,
        severity,
        title: input.title.slice(0, 120),
        body: input.body.slice(0, 500),
        link: input.link,
        dedupeKey: input.dedupeKey,
      }));
    if (!docs.length) return 0;
    try {
      const inserted = await Notification.insertMany(docs, { ordered: false });
      return inserted.length;
    } catch (err) {
      // Duplicate keys mean this event was already delivered to that person.
      const e = err as { code?: number; insertedDocs?: unknown[]; writeErrors?: unknown[] };
      if (e.code === 11000 || e.writeErrors) return e.insertedDocs?.length ?? 0;
      throw err;
    }
  } catch (err) {
    logger.error({ err, type: input.type }, 'notification delivery failed');
    return 0;
  }
}

export function notificationDto(n: {
  _id: Types.ObjectId;
  householdId: Types.ObjectId;
  type: string;
  severity: string;
  title: string;
  body: string;
  link?: string | null;
  createdAt: Date;
  readAt?: Date | null;
}): NotificationDto {
  return {
    id: String(n._id),
    householdId: String(n.householdId),
    type: n.type as NotificationType,
    severity: n.severity as NotificationSeverity,
    title: n.title,
    body: n.body,
    createdAt: n.createdAt.toISOString(),
    readAt: n.readAt ? n.readAt.toISOString() : null,
    link: n.link ?? null,
  };
}
