import { Schema, model, type InferSchemaType, type Types } from 'mongoose';
import { HOUSEHOLD_ROLES } from '@homelink/contracts';

const householdSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    timezone: { type: String, required: true, default: 'Africa/Nairobi' },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['active', 'deleted'], default: 'active' },
    deletedAt: { type: Date },
  },
  { timestamps: true },
);
householdSchema.index({ ownerId: 1 });
householdSchema.index({ status: 1, createdAt: -1 });

export type HouseholdDoc = InferSchemaType<typeof householdSchema> & { _id: Types.ObjectId; createdAt: Date };
export const Household = model('Household', householdSchema, 'households');

const membershipSchema = new Schema(
  {
    householdId: { type: Schema.Types.ObjectId, ref: 'Household', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: HOUSEHOLD_ROLES, required: true },
    status: { type: String, enum: ['active', 'removed'], default: 'active' },
    removedAt: { type: Date },
  },
  { timestamps: true },
);
membershipSchema.index({ householdId: 1, userId: 1 }, { unique: true });
membershipSchema.index({ userId: 1, status: 1 });

export const Membership = model('Membership', membershipSchema, 'householdMembers');

/**
 * Household invitations. The token is shown once to the inviter and stored
 * only as a SHA-256 hash. Optional `email` restricts acceptance to an account
 * with that (verified) email address.
 */
const invitationSchema = new Schema(
  {
    householdId: { type: Schema.Types.ObjectId, ref: 'Household', required: true },
    tokenHash: { type: String, required: true },
    role: { type: String, enum: HOUSEHOLD_ROLES, required: true },
    email: { type: String, lowercase: true, trim: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdByLabel: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    acceptedAt: { type: Date },
    acceptedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    revokedAt: { type: Date },
  },
  { timestamps: true },
);
invitationSchema.index({ tokenHash: 1 }, { unique: true });
invitationSchema.index({ householdId: 1, createdAt: -1 });
// Expired invitations are deleted 30 days after expiry.
invitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 30 * 86400 });

export type InvitationDoc = InferSchemaType<typeof invitationSchema> & { _id: Types.ObjectId; createdAt: Date };
export const Invitation = model('Invitation', invitationSchema, 'householdInvitations');
