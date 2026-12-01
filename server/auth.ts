import type { NextFunction, Request, Response } from 'express';
import { config } from './config.js';
import {
  createSession,
  findLicenseByUser,
  findSessionByTokenHash,
  findUserById,
  licenseIsUsable,
  type LicenseRecord,
  type UserRecord,
} from './db.js';
import {
  clearSessionCookie,
  parseCookies,
  randomToken,
  setSessionCookie,
  sha256,
} from './security.js';

export interface AuthContext {
  user: UserRecord;
  license: LicenseRecord | undefined;
  sessionTokenHash: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

/** Load the session (if any) for every request without requiring it. */
export function attachSession(req: Request, _res: Response, next: NextFunction): void {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[config.sessionCookie];
  if (token) {
    const tokenHash = sha256(token);
    const session = findSessionByTokenHash(tokenHash);
    if (session) {
      const user = findUserById(session.userId);
      if (user) {
        req.auth = { user, license: findLicenseByUser(user.id), sessionTokenHash: tokenHash };
      }
    }
  }
  next();
}

export function issueSession(req: Request, res: Response, user: UserRecord): void {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + config.sessionTtlDays * 24 * 60 * 60 * 1000).toISOString();
  createSession({
    id: `ses_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    userId: user.id,
    tokenHash: sha256(token),
    createdAt: new Date().toISOString(),
    expiresAt,
    userAgent: (req.headers['user-agent'] ?? '').slice(0, 200) || null,
    ip: req.ip ?? null,
  });
  setSessionCookie(res, config.sessionCookie, token, config.sessionTtlDays);
}

export function destroySession(req: Request, res: Response): void {
  if (req.auth) {
    const { deleteSession } = requireDb();
    deleteSession(req.auth.sessionTokenHash);
  }
  clearSessionCookie(res, config.sessionCookie);
}

// Kept as a function so the module graph stays acyclic for tests.
function requireDb() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return { deleteSession: (hash: string) => import('./db.js').then((m) => m.deleteSession(hash)) } as unknown as {
    deleteSession: (hash: string) => void;
  };
}

export function requireUser(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });
    return;
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });
    return;
  }
  if (req.auth.user.role !== 'ADMIN') {
    res.status(403).json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    return;
  }
  next();
}

/**
 * Premium endpoints require an active lifetime licence. Verification happens
 * server-side on every request, never from client-provided flags.
 */
export function requireLicence(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });
    return;
  }
  const license = findLicenseByUser(req.auth.user.id);
  if (!licenseIsUsable(license)) {
    res.status(403).json({
      error: 'An active lifetime licence is required to scan charts',
      code: 'LICENCE_REQUIRED',
      licenseStatus: license?.status ?? 'NONE',
    });
    return;
  }
  req.auth.license = license;
  next();
}

export function publicUser(user: UserRecord) {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    whatsapp: user.whatsapp,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export function publicLicense(license: LicenseRecord | undefined) {
  if (!license) {
    return { status: 'NONE' as const, key: null, lifetime: false, activatedAt: null, issuedAt: null };
  }
  return {
    status: license.status,
    key: license.status === 'ACTIVE' || license.status === 'SUSPENDED' ? license.key : null,
    lifetime: true,
    activatedAt: license.activatedAt,
    issuedAt: license.issuedAt,
  };
}
