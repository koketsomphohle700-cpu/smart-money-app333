import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import {
  addAudit,
  adminMetrics,
  countScans,
  createKey,
  createUser,
  findKeyByValue,
  findLicenseByKey,
  findLicenseByUser,
  findUserByEmail,
  findUserById,
  getKey,
  getPayment,
  getSettings,
  listAudits,
  listKeys,
  listLicenses,
  listPayments,
  listScans,
  listUsers,
  saveLicense,
  updatePayment,
  updateKey,
  updateSettings,
  updateUser,
  type LicenseRecord,
  type UserRecord,
} from '../db.js';
import { issueSession, publicLicense, publicUser, requireAdmin } from '../auth.js';
import { cleanText, clientIp, generateLicenseKey, hashPassword, newId, secretEquals } from '../security.js';
import { adminPortalLimiter } from '../limits.js';
import { issueLifetimeLicense, licenceView } from '../licence.js';
import { proofDigest, safeProofPath } from './payment.js';

const KEY_RE = /^[A-Z0-9][A-Z0-9-]{6,60}$/i;

const portalSchema = z.object({ password: z.string().min(1).max(200) });

/**
 * Resolve the administrator account that owns portal sessions, creating it on
 * first use so the owner can sign in before any customer exists.
 */
function ensureAdminAccount(portalPassword: string): UserRecord {
  const preferred = config.adminEmail;
  if (preferred) {
    const existing = findUserByEmail(preferred);
    if (existing) {
      if (existing.role !== 'ADMIN') updateUser(existing.id, { role: 'ADMIN' });
      return findUserByEmail(preferred) ?? existing;
    }
  }
  const anyAdmin = listUsers().find((user) => user.role === 'ADMIN');
  if (anyAdmin) return anyAdmin;

  const now = new Date().toISOString();
  const created = createUser({
    id: newId('usr'),
    fullName: 'Platform Owner',
    email: preferred || 'owner@srintelligence.local',
    whatsapp: '',
    passwordHash: hashPassword(portalPassword),
    role: 'ADMIN',
    createdAt: now,
    updatedAt: now,
  });
  addAudit({
    actorId: null,
    actorEmail: created.email,
    action: 'admin.portal_bootstrapped',
    target: created.id,
    detail: 'Administrator account created by the admin portal sign-in',
    ip: null,
  });
  return created;
}

export function adminRouter(): Router {
  const router = Router();

  /**
   * Administrator sign-in portal. The secret lives only in the server
   * environment, is compared in constant time, is rate limited per IP and is
   * never included in any response or client bundle.
   */
  router.post('/session', (req, res) => {
    const ip = clientIp(req);
    const expected = config.adminPortalPassword;
    if (!expected) {
      res.status(503).json({
        error: 'Administrator sign-in is not configured on this server.',
        code: 'ADMIN_PORTAL_DISABLED',
      });
      return;
    }
    if (!adminPortalLimiter.take(`admin-portal:${ip}`)) {
      addAudit({
        actorId: null,
        actorEmail: 'admin-portal',
        action: 'admin.portal_rate_limited',
        target: null,
        detail: 'Administrator sign-in rate limit reached',
        ip,
      });
      res.status(429).json({
        error: 'Too many administrator sign-in attempts. Please wait 15 minutes.',
        code: 'RATE_LIMITED',
      });
      return;
    }
    const parsed = portalSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter the administrator password.', code: 'INVALID_INPUT' });
      return;
    }
    if (!secretEquals(parsed.data.password, expected)) {
      addAudit({
        actorId: null,
        actorEmail: 'admin-portal',
        action: 'admin.portal_login_failed',
        target: null,
        detail: 'Incorrect administrator password',
        ip,
      });
      res.status(401).json({ error: 'Incorrect administrator password.', code: 'INVALID_CREDENTIALS' });
      return;
    }
    const admin = ensureAdminAccount(expected);
    issueSession(req, res, admin);
    addAudit({
      actorId: admin.id,
      actorEmail: admin.email,
      action: 'admin.portal_login',
      target: admin.id,
      detail: 'Signed in through the administrator portal',
      ip,
    });
    res.json({ user: publicUser(admin), license: publicLicense(findLicenseByUser(admin.id)) });
  });

  router.use(requireAdmin);

  router.get('/metrics', (_req, res) => {
    res.json({
      metrics: adminMetrics(),
      priceCents: config.brand.priceCents,
      geminiConfigured: Boolean(config.geminiApiKey),
      licensePortalUrl: getSettings().licensePortalUrl,
      licensePortalSecretConfigured: Boolean(process.env.LICENSE_PORTAL_SECRET),
    });
  });

  router.get('/customers', (_req, res) => {
    const users = listUsers();
    const payments = listPayments();
    res.json({
      customers: users.map((user) => {
        const license = findLicenseByUser(user.id);
        const userPayments = payments.filter((p) => p.userId === user.id);
        return {
          id: user.id,
          fullName: user.fullName,
          email: user.email,
          whatsapp: user.whatsapp,
          role: user.role,
          createdAt: user.createdAt,
          license: licenceView(license),
          payments: userPayments.length,
          latestPaymentStatus: userPayments[0]?.status ?? null,
          scans: countScans({ userId: user.id }),
        };
      }),
    });
  });

  router.get('/payments', (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : '';
    const users = new Map(listUsers().map((u) => [u.id, u]));
    const rows = listPayments()
      .filter((p) => (status ? p.status === status : true))
      .map((p) => {
        const user = users.get(p.userId);
        return {
          ...p,
          proofFile: undefined,
          proofDigest: p.proofFile ? proofDigest(p.proofFile) : null,
          customer: user
            ? { id: user.id, fullName: user.fullName, email: user.email, whatsapp: user.whatsapp }
            : null,
          hasProof: Boolean(p.proofFile),
        };
      });
    res.json({ payments: rows });
  });

  router.get('/payments/:id/proof', (req, res) => {
    const payment = getPayment(req.params.id);
    if (!payment?.proofFile) {
      res.status(404).json({ error: 'No proof is stored for that payment.', code: 'NOT_FOUND' });
      return;
    }
    const file = safeProofPath(payment.proofFile);
    if (!file) {
      res.status(404).json({ error: 'The proof file is no longer available.', code: 'NOT_FOUND' });
      return;
    }
    addAudit({
      actorId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      action: 'payment.proof_viewed',
      target: payment.id,
      detail: `Viewed proof of payment for ${payment.reference}`,
      ip: clientIp(req),
    });
    res.sendFile(file);
  });

  router.post('/payments/:id/verify', (req, res) => {
    const schema = z.object({
      note: z.string().max(300).optional(),
      licenseKey: z.string().max(60).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid verification details.', code: 'INVALID_INPUT' });
      return;
    }
    const payment = getPayment(req.params.id);
    if (!payment) {
      res.status(404).json({ error: 'Payment not found.', code: 'NOT_FOUND' });
      return;
    }
    if (payment.status === 'VERIFIED') {
      res.status(409).json({ error: 'This payment has already been verified.', code: 'ALREADY_VERIFIED' });
      return;
    }
    const user = findUserById(payment.userId);
    if (!user) {
      res.status(404).json({ error: 'The customer account for this payment no longer exists.', code: 'NOT_FOUND' });
      return;
    }
    const suppliedKey = parsed.data.licenseKey ? cleanText(parsed.data.licenseKey, 60).toUpperCase() : '';
    if (suppliedKey && !KEY_RE.test(suppliedKey)) {
      res.status(400).json({ error: 'That licence key format is not valid.', code: 'INVALID_KEY' });
      return;
    }
    if (suppliedKey) {
      const clash = findLicenseByKey(suppliedKey);
      if (clash && clash.userId !== user.id) {
        res.status(409).json({ error: 'That licence key is already assigned to another customer.', code: 'KEY_TAKEN' });
        return;
      }
    }

    const now = new Date().toISOString();
    updatePayment(payment.id, {
      status: 'VERIFIED',
      reviewedAt: now,
      reviewedBy: req.auth!.user.email,
      rejectionReason: null,
      note: cleanText(parsed.data.note, 300) || payment.note,
    });
    const license = issueLifetimeLicense({
      userId: user.id,
      actorEmail: req.auth!.user.email,
      notes: `Activated after verified R100 payment ${payment.reference}`,
      source: suppliedKey ? 'PORTAL' : 'MANUAL',
      key: suppliedKey || undefined,
    });
    addAudit({
      actorId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      action: 'payment.verified',
      target: payment.id,
      detail: `Verified payment ${payment.reference} for ${user.email}; lifetime licence ${license.key} activated`,
      ip: clientIp(req),
    });
    res.json({ payment: { id: payment.id, status: 'VERIFIED', reviewedAt: now }, license: licenceView(license) });
  });

  router.post('/payments/:id/reject', (req, res) => {
    const reason = cleanText(req.body?.reason, 300);
    if (!reason) {
      res.status(400).json({ error: 'Give a reason so the customer knows what to fix.', code: 'REASON_REQUIRED' });
      return;
    }
    const payment = getPayment(req.params.id);
    if (!payment) {
      res.status(404).json({ error: 'Payment not found.', code: 'NOT_FOUND' });
      return;
    }
    if (payment.status === 'VERIFIED') {
      res.status(409).json({ error: 'Verified payments cannot be rejected.', code: 'ALREADY_VERIFIED' });
      return;
    }
    const now = new Date().toISOString();
    updatePayment(payment.id, {
      status: 'REJECTED',
      reviewedAt: now,
      reviewedBy: req.auth!.user.email,
      rejectionReason: reason,
    });
    addAudit({
      actorId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      action: 'payment.rejected',
      target: payment.id,
      detail: `Rejected payment ${payment.reference}: ${reason}`,
      ip: clientIp(req),
    });
    res.json({ payment: { id: payment.id, status: 'REJECTED', rejectionReason: reason } });
  });

  /**
   * Handout keys: generated here, redeemed by the customer in their own UI.
   */
  router.get('/keys', (_req, res) => {
    res.json({
      keys: listKeys().map((record) => ({
        id: record.id,
        key: record.key,
        status: record.status,
        createdAt: record.createdAt,
        createdBy: record.createdBy,
        usedBy: record.usedBy,
        usedAt: record.usedAt,
        note: record.note,
      })),
    });
  });

  router.post('/keys', (req, res) => {
    const requested = Number(req.body?.count ?? 1);
    const count = Math.min(Math.max(Number.isFinite(requested) ? Math.trunc(requested) : 1, 1), 20);
    const note = cleanText(req.body?.note, 200) || 'Handout licence key';
    const now = new Date().toISOString();
    const created = Array.from({ length: count }, () => {
      const key = generateLicenseKey();
      return createKey({
        id: newId('key'),
        key,
        status: 'UNUSED',
        createdAt: now,
        createdBy: req.auth!.user.email,
        usedBy: null,
        usedAt: null,
        note,
      });
    });
    addAudit({
      actorId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      action: 'license.keys_generated',
      target: null,
      detail: `Generated ${created.length} handout licence key(s)`,
      ip: clientIp(req),
    });
    res.status(201).json({
      keys: created.map((record) => ({
        id: record.id,
        key: record.key,
        status: record.status,
        createdAt: record.createdAt,
        createdBy: record.createdBy,
        usedBy: record.usedBy,
        usedAt: record.usedAt,
        note: record.note,
      })),
    });
  });

  router.delete('/keys/:id', (req, res) => {
    const record = getKey(req.params.id);
    if (!record) {
      res.status(404).json({ error: 'That licence key no longer exists.', code: 'NOT_FOUND' });
      return;
    }
    if (record.status === 'USED') {
      res.status(409).json({
        error: 'This key is already active on a customer account. Suspend or revoke their licence instead.',
        code: 'KEY_ALREADY_USED',
      });
      return;
    }
    updateKey(record.id, { status: 'REVOKED' });
    addAudit({
      actorId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      action: 'license.key_cancelled',
      target: record.id,
      detail: `Cancelled handout licence key ${record.key}`,
      ip: clientIp(req),
    });
    res.json({ key: { id: record.id, key: record.key, status: 'REVOKED' } });
  });

  router.get('/licenses', (_req, res) => {
    const users = new Map(listUsers().map((u) => [u.id, u]));
    res.json({
      licenses: listLicenses().map((license) => ({
        ...licenceView(license),
        customer: users.get(license.userId)
          ? {
              id: license.userId,
              fullName: users.get(license.userId)!.fullName,
              email: users.get(license.userId)!.email,
            }
          : null,
      })),
    });
  });

  router.post('/licenses/generate', (req, res) => {
    const userId = cleanText(req.body?.userId, 40);
    const notes = cleanText(req.body?.notes, 300) || 'Lifetime licence generated by administrator';
    const user = findUserById(userId);
    if (!user) {
      res.status(404).json({ error: 'Select a customer to assign the licence to.', code: 'CUSTOMER_REQUIRED' });
      return;
    }
    const existing = findLicenseByUser(user.id);
    if (existing && existing.status === 'ACTIVE') {
      res.status(409).json({ error: 'This customer already holds an active lifetime licence.', code: 'LICENSE_EXISTS' });
      return;
    }
    const license = issueLifetimeLicense({
      userId: user.id,
      actorEmail: req.auth!.user.email,
      notes,
      source: 'MANUAL',
    });
    addAudit({
      actorId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      action: 'license.generated',
      target: user.id,
      detail: `Generated lifetime licence ${license.key} for ${user.email}`,
      ip: clientIp(req),
    });
    res.status(201).json({ license: licenceView(license) });
  });

  router.post('/licenses/assign', (req, res) => {
    const userId = cleanText(req.body?.userId, 40);
    const rawKey = cleanText(req.body?.key, 60).toUpperCase();
    if (!KEY_RE.test(rawKey)) {
      res.status(400).json({ error: 'Enter the licence key issued by your portal.', code: 'INVALID_KEY' });
      return;
    }
    const user = findUserById(userId);
    if (!user) {
      res.status(404).json({ error: 'Select a customer to assign the licence to.', code: 'CUSTOMER_REQUIRED' });
      return;
    }
    const clash = findLicenseByKey(rawKey);
    if (clash && clash.userId !== user.id) {
      res.status(409).json({ error: 'That licence key is already assigned to another customer.', code: 'KEY_TAKEN' });
      return;
    }
    const license = issueLifetimeLicense({
      userId: user.id,
      actorEmail: req.auth!.user.email,
      notes: `Key assigned from the owner's licence portal`,
      source: 'PORTAL',
      key: rawKey,
    });
    addAudit({
      actorId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      action: 'license.assigned',
      target: user.id,
      detail: `Assigned portal licence ${rawKey} to ${user.email}`,
      ip: clientIp(req),
    });
    res.json({ license: licenceView(license) });
  });

  router.post('/licenses/:userId/suspend', (req, res) => {
    const reason = cleanText(req.body?.reason, 300);
    if (!reason) {
      res.status(400).json({ error: 'Give a reason for the suspension.', code: 'REASON_REQUIRED' });
      return;
    }
    const license = findLicenseByUser(req.params.userId);
    if (!license) {
      res.status(404).json({ error: 'That customer has no licence.', code: 'NOT_FOUND' });
      return;
    }
    const updated = saveLicense({
      ...license,
      status: 'SUSPENDED',
      suspendedAt: new Date().toISOString(),
      notes: reason,
    });
    addAudit({
      actorId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      action: 'license.suspended',
      target: updated.userId,
      detail: `Suspended licence ${updated.key}: ${reason}`,
      ip: clientIp(req),
    });
    res.json({ license: licenceView(updated) });
  });

  router.post('/licenses/:userId/revoke', (req, res) => {
    const reason = cleanText(req.body?.reason, 300);
    if (!reason) {
      res.status(400).json({ error: 'Give a reason for the revocation.', code: 'REASON_REQUIRED' });
      return;
    }
    const license = findLicenseByUser(req.params.userId);
    if (!license) {
      res.status(404).json({ error: 'That customer has no licence.', code: 'NOT_FOUND' });
      return;
    }
    const updated = saveLicense({
      ...license,
      status: 'REVOKED',
      revokedAt: new Date().toISOString(),
      notes: reason,
    });
    addAudit({
      actorId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      action: 'license.revoked',
      target: updated.userId,
      detail: `Revoked licence ${updated.key}: ${reason}`,
      ip: clientIp(req),
    });
    res.json({ license: licenceView(updated) });
  });

  router.get('/scans', (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 50, 100);
    const users = new Map(listUsers().map((u) => [u.id, u]));
    res.json({
      scans: listScans({ limit, offset: 0 }).map((scan) => ({
        ...scan,
        customerEmail: users.get(scan.userId)?.email ?? 'unknown',
      })),
      total: countScans(),
    });
  });

  router.get('/audits', (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 100, 200);
    res.json({ audits: listAudits(limit) });
  });

  router.get('/settings', (_req, res) => {
    res.json({
      settings: getSettings(),
      licensePortalSecretConfigured: Boolean(process.env.LICENSE_PORTAL_SECRET),
      instructions: [
        'Set LICENSE_PORTAL_URL and LICENSE_PORTAL_SECRET as server environment variables so the portal credentials never reach the browser.',
        'Automatic portal calls stay disabled until the real API documentation is supplied; use manual key generation and assignment meanwhile.',
        'Lifetime licences are created without an expiry date and never renew.',
      ],
    });
  });

  router.post('/settings', (req, res) => {
    const url = cleanText(req.body?.licensePortalUrl, 300);
    if (url && !/^https:\/\/[^\s]+$/i.test(url)) {
      res.status(400).json({ error: 'The licence portal URL must start with https://', code: 'INVALID_URL' });
      return;
    }
    const settings = updateSettings({ licensePortalUrl: url }, req.auth!.user.email);
    addAudit({
      actorId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      action: 'settings.updated',
      target: 'licensePortalUrl',
      detail: url ? `Licence portal URL set to ${url}` : 'Licence portal URL cleared',
      ip: clientIp(req),
    });
    res.json({ settings });
  });

  return router;
}
