// Tokens: `v1_` + 128 random bits (base64url). Only the SHA-256 hash is stored, and the lookup
// document is keyed by it, so a token is found without a query and never appears in the database or a log.
import { createHash, randomBytes } from 'node:crypto';

const PREFIX = 'v1_';
const TOKEN_BYTES = 16;
const TOKEN_PATTERN = /^v1_[A-Za-z0-9_-]{22}$/;

export function newToken(): string {
  return PREFIX + randomBytes(TOKEN_BYTES).toString('base64url');
}

export function isToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
