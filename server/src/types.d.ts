import type { Types } from 'mongoose';
import type { HouseholdRole } from '@homelink/contracts';

declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: Types.ObjectId;
        email: string;
        displayName: string;
        platformRole: 'none' | 'support' | 'admin';
        /** Refresh-token family of the current session; null for Firebase tokens. */
        sessionId: string | null;
      };
      household?: { id: Types.ObjectId; name: string; role: HouseholdRole };
      gateway?: { id: Types.ObjectId; householdId: Types.ObjectId; name: string; kind: string };
      rawBody?: Buffer;
    }
  }
}

export {};
