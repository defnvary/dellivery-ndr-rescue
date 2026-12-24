import { MongoClient } from 'mongodb';

const deadlineMs = 2_000;

export function openDatabase(uri: string, name: string) {
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: deadlineMs, connectTimeoutMS: deadlineMs,
    socketTimeoutMS: deadlineMs, waitQueueTimeoutMS: deadlineMs, maxPoolSize: 8,
  });
  const db = client.db(name);
  const metadata = db.collection<{ service: string; initializedAt: Date; schemaVersion: number }>('app_metadata');
  let initialized = false;
  let closing = false;
  return {
    db,
    async initialize(initializeIndexes?: () => Promise<void>) {
      await client.connect();
      await metadata.createIndex({ service: 1 }, { name: 'unique_service', unique: true });
      await metadata.updateOne({ service: 'ndr-rescue' }, {
        $setOnInsert: { service: 'ndr-rescue', initializedAt: new Date(), schemaVersion: 1 },
      }, { upsert: true, writeConcern: { w: 'majority' } });
      await initializeIndexes?.();
      initialized = true;
    },
    async ready(): Promise<boolean> {
      if (!initialized || closing) return false;
      try {
        await db.command({ ping: 1 }, { signal: AbortSignal.timeout(deadlineMs) });
        return !closing;
      } catch {
        return false;
      }
    },
    async close() {
      closing = true;
      await client.close();
    },
  };
}
