import assert from 'node:assert/strict';
import test from 'node:test';
import { MongoClient } from 'mongodb';
import { loadConfig } from '../server/src/config.ts';
import { openDatabase } from '../server/src/database.ts';

function loadTestConfig() {
  try {
    return loadConfig({ NODE_ENV: 'test', MONGODB_URI: process.env.MONGODB_TEST_URI });
  } catch {
    throw new Error('Set MONGODB_TEST_URI to an Atlas SRV URI for a user scoped to dellivery_ndr_test');
  }
}

const config = loadTestConfig();

test('Atlas test database initializes and preserves the marker across reconnect', async () => {
  let step = 'construct test clients';
  const clients: Array<{ close: () => Promise<void> }> = [];
  try {
    const uri = config.MONGODB_URI;
    const name = config.MONGODB_DB;
    const observer = new MongoClient(uri, { serverSelectionTimeoutMS: 5_000, socketTimeoutMS: 5_000 });
    clients.push(observer);
    const first = openDatabase(uri, name);
    clients.push(first);
    const second = openDatabase(uri, name);
    clients.push(second);
    const metadata = observer.db(name).collection('app_metadata');
    const service = { service: 'ndr-rescue' };

    step = 'initialize and check the unique index';
    assert.equal(await first.ready(), false);
    await first.initialize();
    assert.equal(await first.ready(), true);
    const before = await metadata.findOne(service);
    assert.ok(before?.initializedAt instanceof Date);
    assert.equal(before.schemaVersion, 1);
    assert.equal((await metadata.indexes()).find(index => index.name === 'unique_service')?.unique, true);

    step = 'reconnect and verify persistence';
    await first.close();
    assert.equal(await first.ready(), false);
    await second.initialize();
    assert.equal(await second.ready(), true);
    assert.deepEqual(await metadata.findOne(service), before);
    assert.equal(await metadata.countDocuments(service), 1);
  } catch {
    throw new Error(`Atlas integration failed: ${step}. Check test credentials, network access, and database setup.`);
  } finally {
    // The dedicated test DB is reused; do not delete its persistent marker or drop collections.
    await Promise.allSettled(clients.map(client => client.close()));
  }
});
