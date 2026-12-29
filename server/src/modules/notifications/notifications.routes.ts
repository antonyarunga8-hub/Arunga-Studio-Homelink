import { Router } from 'express';
import type { Types } from 'mongoose';
import { z } from 'zod';
import { notificationPreferencesSchema, type NotificationPreferences } from '@homelink/contracts';
import { notFound } from '../../lib/errors';
import { requireHousehold } from '../../middleware/household-access';
import { objectId, parse } from '../../middleware/validate';
import { Membership } from '../households/household.models';
import { Notification, notificationDto, NotificationPreference } from './notifications';

export const notificationListQuery = z
  .object({
    householdId: z.string().regex(/^[a-f0-9]{24}$/).optional(),
    unread: z.enum(['true', 'false']).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
    before: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const readAllBody = z.object({ householdId: z.string().regex(/^[a-f0-9]{24}$/).optional() }).strict();

export function notificationRoutes(): Router {
  const r = Router();

  /** Only notifications from households the user still belongs to are returned. */
  async function activeHouseholdIds(userId: Types.ObjectId) {
    return (await Membership.find({ userId, status: 'active' }).select('householdId').lean()).map((m) => m.householdId);
  }

  r.get('/notifications', async (req, res) => {
    const q = parse(notificationListQuery, req.query);
    const ids = await activeHouseholdIds(req.auth!.userId);
    const householdFilter = q.householdId ? ids.filter((id) => String(id) === q.householdId) : ids;
    const filter = {
      userId: req.auth!.userId,
      householdId: { $in: householdFilter },
      ...(q.unread === 'true' ? { readAt: null } : {}),
      ...(q.before ? { createdAt: { $lt: new Date(q.before) } } : {}),
    };
    const [items, unread] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).limit(q.limit).lean(),
      Notification.countDocuments({ userId: req.auth!.userId, householdId: { $in: householdFilter }, readAt: null }),
    ]);
    const dtos = items.map(notificationDto);
    res.json({ items: dtos, unread, nextBefore: dtos.length === q.limit ? dtos[dtos.length - 1]!.createdAt : null });
  });

  r.post('/notifications/:notificationId/read', async (req, res) => {
    const n = await Notification.findOneAndUpdate(
      { _id: objectId(req.params.notificationId), userId: req.auth!.userId },
      [{ $set: { readAt: { $ifNull: ['$readAt', '$$NOW'] } } }],
      { returnDocument: 'after', updatePipeline: true },
    ).lean();
    if (!n) throw notFound('Notification not found');
    res.json(notificationDto(n));
  });

  r.post('/notifications/read-all', async (req, res) => {
    const input = parse(readAllBody, req.body ?? {});
    const result = await Notification.updateMany(
      { userId: req.auth!.userId, readAt: null, ...(input.householdId ? { householdId: objectId(input.householdId) } : {}) },
      { readAt: new Date() },
    );
    res.json({ updated: result.modifiedCount });
  });

  r.get('/households/:householdId/notification-preferences', requireHousehold('notifications.read'), async (req, res) => {
    const p = await NotificationPreference.findOne({ userId: req.auth!.userId, householdId: req.household!.id }).lean();
    const body: NotificationPreferences = {
      minSeverity: (p?.minSeverity ?? 'info') as NotificationPreferences['minSeverity'],
      mutedTypes: (p?.mutedTypes ?? []) as NotificationPreferences['mutedTypes'],
    };
    res.json(body);
  });

  r.put('/households/:householdId/notification-preferences', requireHousehold('notifications.read'), async (req, res) => {
    const input = parse(notificationPreferencesSchema, req.body);
    await NotificationPreference.updateOne(
      { userId: req.auth!.userId, householdId: req.household!.id },
      { minSeverity: input.minSeverity, mutedTypes: input.mutedTypes },
      { upsert: true },
    );
    res.json(input);
  });

  return r;
}
