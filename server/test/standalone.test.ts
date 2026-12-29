import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { inTransaction } from '../src/infrastructure/transaction';

/** Local development often uses a single mongod without a replica set, which has no transactions. */
let server: MongoMemoryServer;
beforeAll(async () => {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri('standalone_test'));
}, 120_000);
afterAll(async () => {
  await mongoose.disconnect();
  await server?.stop();
});

it('runs without a transaction on a standalone server', async () => {
  const Thing = mongoose.model('Thing', new mongoose.Schema({ n: Number }));
  const doc = await inTransaction(async (session) => (await Thing.create([{ n: 1 }], { session: session ?? undefined }))[0]!);
  expect(doc.n).toBe(1);
  expect(await Thing.countDocuments()).toBe(1);
});

it('still reports other errors', async () => {
  await expect(inTransaction(async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
});
