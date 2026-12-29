import mongoose from 'mongoose';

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
    if (String((err as Error)?.message).includes('Transaction numbers are only allowed')) return fn(null);
    throw err;
  } finally {
    await session.endSession();
  }
}
