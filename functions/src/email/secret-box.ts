// An org's Gmail App Password at rest. AES-256-GCM with a fresh 12-byte IV per write and the
// org ID as associated data, so a stored box copied into another org's document does not open there.
// The key is the Secret Manager secret MAIL_ENCRYPTION_KEY (32 bytes, base64); `keyVersion` names it, so a
// later key can sit beside this one.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export const MAIL_KEY_VERSION = 1;
const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;

export type SealedBox = { keyVersion: number; iv: string; tag: string; data: string };

/** False for a missing or malformed key: the project setup is at fault, not the stored box. */
export const isMailKey = (keyBase64: string): boolean =>
  Buffer.from(keyBase64, 'base64').length === KEY_BYTES;

function keyOf(keyBase64: string): Buffer {
  const key = Buffer.from(keyBase64, 'base64');
  if (key.length !== KEY_BYTES) throw new Error('MAIL_ENCRYPTION_KEY must be 32 bytes in base64');
  return key;
}

export function seal(plain: string, orgId: string, keyBase64: string): SealedBox {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, keyOf(keyBase64), iv);
  cipher.setAAD(Buffer.from(orgId, 'utf8'));
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return {
    keyVersion: MAIL_KEY_VERSION,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
}

/** Throws when the key, the org or any stored byte differs from the sealing. */
export function open(box: SealedBox, orgId: string, keyBase64: string): string {
  if (box.keyVersion !== MAIL_KEY_VERSION) throw new Error('unknown mail key version');
  const decipher = createDecipheriv(ALGORITHM, keyOf(keyBase64), Buffer.from(box.iv, 'base64'));
  decipher.setAAD(Buffer.from(orgId, 'utf8'));
  decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
  const plain = Buffer.concat([decipher.update(Buffer.from(box.data, 'base64')), decipher.final()]);
  return plain.toString('utf8');
}
