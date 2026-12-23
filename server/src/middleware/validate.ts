import type { ZodType } from 'zod';
import { Types } from 'mongoose';
import { badRequest, notFound } from '../lib/errors';

export function parse<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw badRequest(
      'Request validation failed',
      result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return result.data;
}

/** Parses a route ObjectId; malformed IDs are reported as not found, never as a server error. */
export function objectId(value: unknown): Types.ObjectId {
  if (typeof value !== 'string' || !/^[a-f0-9]{24}$/.test(value)) throw notFound();
  return new Types.ObjectId(value);
}
