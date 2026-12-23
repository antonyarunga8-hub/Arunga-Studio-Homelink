import { Schema, model, type InferSchemaType, type Types } from 'mongoose';

export const PLATFORM_ROLES = ['none', 'support', 'admin'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

const userSchema = new Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    displayName: { type: String, required: true, trim: true, maxlength: 80 },
    authProvider: { type: String, enum: ['local', 'firebase'], required: true },
    /** scrypt hash; only for local provider. Never returned by the API. */
    passwordHash: { type: String, select: false },
    firebaseUid: { type: String },
    status: { type: String, enum: ['active', 'disabled'], default: 'active' },
    /** Incremented to revoke every outstanding access token for this user. */
    tokenVersion: { type: Number, default: 0 },
    emailVerifiedAt: { type: Date },
    /**
     * Platform operator role, independent of household roles. Granted only
     * from the server CLI (`npm run admin:grant`), never through the API.
     */
    platformRole: { type: String, enum: PLATFORM_ROLES, default: 'none' },
    /** Brute-force protection: consecutive failed sign-ins and temporary lock. */
    failedLoginCount: { type: Number, default: 0 },
    lockedUntil: { type: Date },
    lastLoginAt: { type: Date },
    passwordChangedAt: { type: Date },
  },
  { timestamps: true },
);
userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ firebaseUid: 1 }, { unique: true, sparse: true });
userSchema.index({ platformRole: 1 });

export type UserDoc = InferSchemaType<typeof userSchema> & { _id: Types.ObjectId; createdAt: Date; updatedAt: Date };
export const User = model('User', userSchema, 'users');

/**
 * Refresh tokens are stored only as SHA-256 hashes. Each use rotates the
 * token; presenting an already-rotated token revokes its whole family
 * (refresh-token reuse detection). A family is one signed-in session.
 */
const refreshTokenSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    tokenHash: { type: String, required: true },
    family: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    rotatedAt: { type: Date },
    revokedAt: { type: Date },
    userAgent: { type: String, maxlength: 300 },
  },
  { timestamps: true },
);
refreshTokenSchema.index({ tokenHash: 1 }, { unique: true });
refreshTokenSchema.index({ family: 1 });
refreshTokenSchema.index({ userId: 1, revokedAt: 1 });
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken = model('RefreshToken', refreshTokenSchema, 'refreshTokens');

/** Single-use tokens for password reset and email verification (hashed). */
const authTokenSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    purpose: { type: String, enum: ['password_reset', 'email_verify'], required: true },
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date },
  },
  { timestamps: true },
);
authTokenSchema.index({ tokenHash: 1 }, { unique: true });
authTokenSchema.index({ userId: 1, purpose: 1 });
authTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AuthToken = model('AuthToken', authTokenSchema, 'authTokens');
