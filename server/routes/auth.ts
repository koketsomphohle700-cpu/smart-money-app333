import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import {
  addAudit,
  createUser,
  findLicenseByUser,
  findUserByEmail,
  licenseIsUsable,
  listPayments,
  updateUser,
  type UserRecord,
} from '../db.js';
import {
  destroySession,
  issueSession,
  publicLicense,
  publicUser,
  requireUser,
} from '../auth.js';
import {
  RateLimiter,
  cleanText,
  clientIp,
  hashPassword,
  newId,
  verifyPassword,
} from '../security.js';
import { loginAttemptLimiter } from '../limits.js';

const registerSchema = z.object({
  fullName: z.string().min(2).max(80),
  email: z.string().min(5).max(160),
  password: z.string().min(8).max(200),
  whatsapp: z.string().min(7).max(30),
});

const loginSchema = z.object({
  email: z.string().min(5).max(160),
  password: z.string().min(1).max(200),
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

function normaliseWhatsapp(raw: string): string {
  const trimmed = raw.trim().replace(/[\s()-]/g, '');
  return trimmed.startsWith('+') ? trimmed : `+${trimmed.replace(/^0+/, '27')}`.replace('+27', '+27');
}

export function authRouter(): Router {
  const router = Router();

  router.post('/register', (req, res) => {
    const ip = clientIp(req);
    if (!loginAttemptLimiter.take(`register:${ip}`)) {
      res.status(429).json({ error: 'Too many registration attempts. Please try again shortly.', code: 'RATE_LIMITED' });
      return;
    }
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please provide your full name, a valid email, a password of at least 8 characters and a WhatsApp number.',
        code: 'INVALID_INPUT',
      });
      return;
    }
    const fullName = cleanText(parsed.data.fullName, 80);
    const email = parsed.data.email.trim().toLowerCase();
    const whatsapp = normaliseWhatsapp(parsed.data.whatsapp);

    if (!EMAIL_RE.test(email)) {
      res.status(400).json({ error: 'That email address does not look valid.', code: 'INVALID_EMAIL' });
      return;
    }
    if (parsed.data.password.length < 8) {
      res.status(400).json({ error: 'Choose a password with at least 8 characters.', code: 'WEAK_PASSWORD' });
      return;
    }
    if (findUserByEmail(email)) {
      res.status(409).json({ error: 'An account with that email already exists. Please sign in.', code: 'EMAIL_TAKEN' });
      return;
    }

    const now = new Date().toISOString();
    const user: UserRecord = {
      id: newId('usr'),
      fullName,
      email,
      whatsapp,
      passwordHash: hashPassword(parsed.data.password),
      role: 'CUSTOMER',
      createdAt: now,
      updatedAt: now,
    };
    createUser(user);
    issueSession(req, res, user);
    addAudit({
      actorId: user.id,
      actorEmail: user.email,
      action: 'user.registered',
      target: user.id,
      detail: `Customer registered (${user.email})`,
      ip,
    });
    res.status(201).json({ user: publicUser(user), license: publicLicense(undefined) });
  });

  router.post('/login', (req, res) => {
    const ip = clientIp(req);
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Email and password are required.', code: 'INVALID_INPUT' });
      return;
    }
    const email = parsed.data.email.trim().toLowerCase();
    if (!loginAttemptLimiter.take(`login:${ip}:${email}`)) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes.', code: 'RATE_LIMITED' });
      return;
    }
    const user = findUserByEmail(email);
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      addAudit({
        actorId: user?.id ?? null,
        actorEmail: email,
        action: 'user.login_failed',
        target: null,
        detail: 'Failed sign-in attempt',
        ip,
      });
      res.status(401).json({ error: 'Incorrect email or password.', code: 'INVALID_CREDENTIALS' });
      return;
    }
    issueSession(req, res, user);
    addAudit({
      actorId: user.id,
      actorEmail: user.email,
      action: 'user.login',
      target: user.id,
      detail: 'Signed in',
      ip,
    });
    res.json({
      user: publicUser(user),
      license: publicLicense(findLicenseByUser(user.id)),
    });
  });

  router.post('/logout', requireUser, (req, res) => {
    const user = req.auth!.user;
    destroySession(req, res);
    addAudit({
      actorId: user.id,
      actorEmail: user.email,
      action: 'user.logout',
      target: user.id,
      detail: 'Signed out',
      ip: clientIp(req),
    });
    res.json({ ok: true });
  });

  router.get('/me', (req, res) => {
    if (!req.auth) {
      res.json({ user: null, license: publicLicense(undefined), licenseActive: false });
      return;
    }
    const { user } = req.auth;
    const license = findLicenseByUser(user.id);
    const payments = listPayments(user.id);
    res.json({
      user: publicUser(user),
      license: publicLicense(license),
      licenseActive: licenseIsUsable(license),
      payments: payments.map((p) => ({
        id: p.id,
        reference: p.reference,
        status: p.status,
        submittedAt: p.submittedAt,
        reviewedAt: p.reviewedAt,
        rejectionReason: p.rejectionReason,
        amountCents: p.amountCents,
      })),
      bank: config.brand.bank,
      priceCents: config.brand.priceCents,
    });
  });

  router.patch('/profile', requireUser, (req, res) => {
    const schema = z.object({
      fullName: z.string().min(2).max(80).optional(),
      whatsapp: z.string().min(7).max(30).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile details.', code: 'INVALID_INPUT' });
      return;
    }
    const patch: Partial<UserRecord> = {};
    if (parsed.data.fullName) patch.fullName = cleanText(parsed.data.fullName, 80);
    if (parsed.data.whatsapp) patch.whatsapp = normaliseWhatsapp(parsed.data.whatsapp);
    const updated = updateUser(req.auth!.user.id, patch);
    if (!updated) {
      res.status(404).json({ error: 'Account not found.', code: 'NOT_FOUND' });
      return;
    }
    addAudit({
      actorId: updated.id,
      actorEmail: updated.email,
      action: 'user.profile_updated',
      target: updated.id,
      detail: 'Profile details updated',
      ip: clientIp(req),
    });
    res.json({ user: publicUser(updated) });
  });

  return router;
}

export { RateLimiter };
