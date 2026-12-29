import mongoose from 'mongoose';

/** "IllegalOperation": what a standalone server answers to the first write of a transaction. The driver may wrap it in a reworded error without a code. */
const ILLEGAL_OPERATION = 20;

/**
 * Runs `fn` in a MongoDB transaction. Transactions need a replica set (Atlas
 * provides one); on a standalone development server `fn` runs once without a
 * session, so callers must keep their updates conditional as well.
 */
export async function inTransaction<T>(fn: (session: mongoose.ClientSession | null) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (err) {
    const e = err as { code?: unknown; originalError?: { code?: unknown } } | null;
    if (e?.code === ILLEGAL_OPERATION || e?.originalError?.code === ILLEGAL_OPERATION) return fn(null);
    throw err;
  } finally {
    await session.endSession();
  }
}
