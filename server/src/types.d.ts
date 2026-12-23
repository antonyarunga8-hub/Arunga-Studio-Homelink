import type { Types } from 'mongoose';
import type { HouseholdRole } from '@homelink/contracts';

declare global {
  namespace Express {
    interface Request {
      auth?: { userId: Types.ObjectId; email: string; displayName: string };
      household?: { id: Types.ObjectId; name: string; role: HouseholdRole };
      gateway?: { id: Types.ObjectId; householdId: Types.ObjectId; name: string; kind: string };
      rawBody?: Buffer;
    }
  }
}

export {};
