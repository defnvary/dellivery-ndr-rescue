import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { MongoClient } from 'mongodb';
import { openDatabase } from '../server/src/database.ts';

const uri = process.env.MONGODB_TEST_URI;
if (!uri || !/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\//.test(uri)) {
  throw new Error('Set MONGODB_TEST_URI to a disposable Mongo replica set on loopback');
}

test('Mongo startup builds the unique index and reinitialization preserves the marker', async () => {
  const name = `p0_test_${randomUUID().replaceAll('-', '')}`;
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4_000, socketTimeoutMS: 4_000 });
  const first = openDatabase(uri, name);
  const second = openDatabase(uri, name);
  const db = client.db(name);
  const metadata = db.collection('app_metadata');
  try {
    const hello = await db.admin().command({ hello: 1 });
    assert.equal(typeof hello.setName, 'string');
    assert.equal(await first.ready(), false);
    await first.initialize();
    assert.equal(await first.ready(), true);
    const before = await metadata.findOne({ service: 'ndr-rescue' });
    assert.ok(before?.initializedAt instanceof Date);
    assert.equal(before.schemaVersion, 1);
    assert.equal((await metadata.indexes()).find(index => index.name === 'unique_service')?.unique, true);
    await first.close();
    assert.equal(await first.ready(), false);
    await second.initialize();
    assert.equal(await second.ready(), true);
    assert.deepEqual(await metadata.findOne({ service: 'ndr-rescue' }), before);
    assert.equal(await metadata.countDocuments(), 1);
  } finally {
    await first.close();
    await second.close();
    try { await db.dropDatabase(); } finally { await client.close(); }
  }
});
