import type { RequestHandler } from 'express';
import { roleHas, type HouseholdRole, type Permission } from '@homelink/contracts';
import { forbidden, notFound, unauthorized } from '../lib/errors';
import { Household, Membership } from '../modules/households/household.models';
import { audit } from '../modules/audit/audit';
import { objectId } from './validate';

/**
 * Tenant isolation + RBAC for every household-scoped route.
 *
 * - Non-members get 404 (not 403) so household IDs cannot be enumerated.
 * - Members lacking the permission get 403 and a `denied` audit event.
 * - Downstream handlers MUST scope every query by `req.household.id`.
 */
export function requireHousehold(permission: Permission): RequestHandler {
  return async (req, _res, next) => {
    if (!req.auth) throw unauthorized();
    const householdId = objectId(req.params.householdId);

    const membership = await Membership.findOne({ householdId, userId: req.auth.userId, status: 'active' }).lean();
    if (!membership) throw notFound('Household not found');
    const household = await Household.findOne({ _id: householdId, status: 'active' }).lean();
    if (!household) throw notFound('Household not found');

    const role = membership.role as HouseholdRole;
    if (!roleHas(role, permission)) {
      await audit(req, {
        householdId,
        actorType: 'user',
        actorId: req.auth.userId,
        actorLabel: req.auth.email,
        action: `permission.denied`,
        outcome: 'denied',
        metadata: { permission, role, method: req.method, path: req.baseUrl + req.path },
      });
      throw forbidden();
    }
    req.household = { id: householdId, name: household.name, role };
    next();
  };
}
