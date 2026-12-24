import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Db } from 'mongodb';

const derive = promisify(scrypt);
const ttlSeconds = 8 * 60 * 60;
const cookieName = 'ndr_ops';
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
type Session = { _id: string; scope: string; expiresAt: Date };
export const opsSessions = (db: Db) => db.collection<Session>('ops_sessions');

export async function passwordVerifier(password: string) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, 32) as Buffer;
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function opsAuth(db: Db, { email, verifier, secure, scope }: { email: string; verifier: string; secure: boolean; scope: string }) {
  const sessions = opsSessions(db);
  const [, salt, hash] = verifier.split('$');
  const expected = Buffer.from(hash, 'hex');
  // A password change or a demo tenant change invalidates old cookies without retaining raw tokens.
  const namespace = digest(`ops:v1:${scope}:${email}:${verifier}`);
  let verifying = 0;
  const flags = { httpOnly: true, sameSite: 'strict' as const, secure, path: '/api/ops' };
  const parse = (cookies?: string) => {
    const value = cookies?.split(';').map(part => part.trim()).find(part => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
    return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? digest(value) : undefined;
  };
  return {
    name: cookieName, flags, maxAge: ttlSeconds * 1000,
    async login(attemptedEmail: string, password: string, cookies?: string) {
      if (verifying >= 4) return { busy: true as const };
      verifying++;
      try {
        const supplied = await derive(password, Buffer.from(salt, 'hex'), 32) as Buffer;
        if (!timingSafeEqual(expected, supplied) || attemptedEmail !== email) return {};
        const old = parse(cookies);
        if (old) await sessions.deleteOne({ _id: old, scope: namespace });
        const token = randomBytes(32).toString('base64url');
        await sessions.insertOne({ _id: digest(token), scope: namespace, expiresAt: new Date(Date.now() + ttlSeconds * 1000) });
        return { token };
      } finally { verifying--; }
    },
    async authenticated(cookies?: string) {
      const id = parse(cookies);
      return !!id && !!(await sessions.findOne({ _id: id, scope: namespace, expiresAt: { $gt: new Date() } }, { projection: { _id: 1 } }));
    },
    async logout(cookies?: string) {
      const id = parse(cookies);
      if (id) await sessions.deleteOne({ _id: id, scope: namespace });
    },
  };
}
