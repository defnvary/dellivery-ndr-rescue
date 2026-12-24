import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

export type SealedKey = { nonce: string; ciphertext: string; tag: string };

export function evaluatorSecrets(encryptionKey: Buffer, fingerprintKey: Buffer) {
  return {
    space: createHmac('sha256', fingerprintKey).update('eval-recovery-v1').update(encryptionKey).digest('hex'),
    scope(key: string) { return createHmac('sha256', fingerprintKey).update(key).digest('hex'); },
    seal(key: string, scope: string, id: string): SealedKey {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', encryptionKey, nonce);
      cipher.setAAD(Buffer.from(`${scope}:${id}`));
      const ciphertext = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()]);
      return { nonce: nonce.toString('base64'), ciphertext: ciphertext.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
    },
    open(sealed: SealedKey, scope: string, id: string) {
      const decipher = createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(sealed.nonce, 'base64'));
      decipher.setAAD(Buffer.from(`${scope}:${id}`));
      decipher.setAuthTag(Buffer.from(sealed.tag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(sealed.ciphertext, 'base64')), decipher.final()]).toString('utf8');
    },
  };
}
