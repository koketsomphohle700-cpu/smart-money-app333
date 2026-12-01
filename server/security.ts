import crypto from 'node:crypto';
import type { Request, Response } from 'express';

/* ------------------------------------------------------------------ *
 * Password hashing (scrypt, per-password salt, constant time compare)
 * ------------------------------------------------------------------ */

const SCRYPT_KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expected] = parts;
  let derived: Buffer;
  try {
    derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  } catch {
    return false;
  }
  const expectedBuf = Buffer.from(expected, 'hex');
  if (expectedBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

/**
 * Constant-time comparison for a server-held secret (for example the
 * administrator portal password from the environment). Both sides are hashed
 * first so the comparison cannot leak the secret's length or prefix.
 */
export function secretEquals(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  const left = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  const right = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(left, right);
}

/* ------------------------------------------------------------------ *
 * Tokens and identifiers
 * ------------------------------------------------------------------ */

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${crypto.randomBytes(5).toString('hex')}`;
}

/** Human-readable lifetime licence key, e.g. SRI-4F2K-9QMX-7TB1 */
export function generateLicenseKey(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const block = () =>
    Array.from({ length: 4 }, () => alphabet[crypto.randomInt(0, alphabet.length)]).join('');
  return `SRI-${block()}-${block()}-${block()}`;
}

/* ------------------------------------------------------------------ *
 * Cookies
 * ------------------------------------------------------------------ */

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      out[key] = part.slice(idx + 1).trim();
    }
  }
  return out;
}

export function setSessionCookie(res: Response, name: string, token: string, ttlDays: number): void {
  const maxAge = Math.floor(ttlDays * 24 * 60 * 60);
  res.setHeader(
    'Set-Cookie',
    `${name}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${
      process.env.NODE_ENV === 'production' ? '; Secure' : ''
    }`,
  );
}

export function clearSessionCookie(res: Response, name: string): void {
  res.setHeader(
    'Set-Cookie',
    `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${
      process.env.NODE_ENV === 'production' ? '; Secure' : ''
    }`,
  );
}

/* ------------------------------------------------------------------ *
 * Rate limiting (in-process sliding window, per instance)
 * ------------------------------------------------------------------ */

type Bucket = { hits: number[]; };

export class RateLimiter {
  private buckets = new Map<string, Bucket>();

  constructor(private readonly limit: number, private readonly windowMs: number) {}

  /** Returns true when the action is allowed. */
  take(key: string): boolean {
    const now = Date.now();
    const bucket = this.buckets.get(key) ?? { hits: [] };
    bucket.hits = bucket.hits.filter((t) => now - t < this.windowMs);
    if (bucket.hits.length >= this.limit) {
      this.buckets.set(key, bucket);
      return false;
    }
    bucket.hits.push(now);
    this.buckets.set(key, bucket);
    if (this.buckets.size > 5000) {
      for (const [k, b] of this.buckets) {
        if (b.hits.every((t) => now - t >= this.windowMs)) this.buckets.delete(k);
      }
    }
    return true;
  }

  remaining(key: string): number {
    const now = Date.now();
    const bucket = this.buckets.get(key);
    if (!bucket) return this.limit;
    const hits = bucket.hits.filter((t) => now - t < this.windowMs);
    return Math.max(0, this.limit - hits.length);
  }
}

export function clientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0]!.trim();
  }
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

/* ------------------------------------------------------------------ *
 * Input hygiene
 * ------------------------------------------------------------------ */

export function cleanText(value: unknown, maxLength = 500): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLength);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
