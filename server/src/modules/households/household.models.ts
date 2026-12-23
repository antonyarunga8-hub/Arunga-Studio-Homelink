import { Schema, model, type InferSchemaType, type Types } from 'mongoose';
import { HOUSEHOLD_ROLES } from '@homelink/contracts';

const householdSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    timezone: { type: String, required: true, default: 'Africa/Nairobi' },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['active', 'deleted'], default: 'active' },
  },
  { timestamps: true },
);
householdSchema.index({ ownerId: 1 });

export type HouseholdDoc = InferSchemaType<typeof householdSchema> & { _id: Types.ObjectId; createdAt: Date };
export const Household = model('Household', householdSchema, 'households');

const membershipSchema = new Schema(
  {
    householdId: { type: Schema.Types.ObjectId, ref: 'Household', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: HOUSEHOLD_ROLES, required: true },
    status: { type: String, enum: ['active', 'removed'], default: 'active' },
  },
  { timestamps: true },
);
membershipSchema.index({ householdId: 1, userId: 1 }, { unique: true });
membershipSchema.index({ userId: 1, status: 1 });

export const Membership = model('Membership', membershipSchema, 'householdMembers');
