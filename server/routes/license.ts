import { Router } from 'express';
import { z } from 'zod';
import {
  addAudit,
  findKeyByValue,
  findLicenseByUser,
  licenseIsUsable,
  updateKey,
} from '../db.js';
import { requireUser } from '../auth.js';
import { cleanText, clientIp } from '../security.js';
import { licenceActivationLimiter } from '../limits.js';
import { issueLifetimeLicense, licenceView } from '../licence.js';

const KEY_RE = /^[A-Z0-9][A-Z0-9-]{6,60}$/i;

/**
 * Customer-facing licence activation: a signed-in customer redeems a key the
 * owner generated in the admin dashboard, which unlocks every premium feature.
 */
export function licenseRouter() {
  const router = Router();

  router.post('/activate', requireUser, (req, res) => {
    const ip = clientIp(req);
    const user = req.auth!.user;

    if (!licenceActivationLimiter.take(`licence-activate:${ip}`)) {
      addAudit({
        actorId: user.id,
        actorEmail: user.email,
        action: 'license.activate_rate_limited',
        target: null,
        detail: 'Licence activation rate limit reached',
        ip,
      });
      res.status(429).json({
        error: 'Too many licence key attempts. Wait 15 minutes and try again.',
        code: 'RATE_LIMITED',
      });
      return;
    }

    const parsed = z.object({ key: z.string().min(4).max(60) }).safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter the licence key you were given.', code: 'INVALID_INPUT' });
      return;
    }
    const key = cleanText(parsed.data.key, 60).toUpperCase();
    if (!KEY_RE.test(key)) {
      res.status(400).json({
        error: 'That licence key format is not valid. Keys look like SRI-XXXX-XXXX-XXXX.',
        code: 'INVALID_KEY',
      });
      return;
    }

    const current = findLicenseByUser(user.id);
    if (licenseIsUsable(current)) {
      res.status(409).json({
        error: 'Your lifetime licence is already active.',
        code: 'ALREADY_ACTIVE',
        license: licenceView(current),
      });
      return;
    }
    if (current && (current.status === 'SUSPENDED' || current.status === 'REVOKED')) {
      res.status(403).json({
        error: 'This account holds a suspended or revoked licence. Contact the owner on WhatsApp to resolve it.',
        code: 'LICENCE_BLOCKED',
        license: licenceView(current),
      });
      return;
    }

    const record = findKeyByValue(key);
    if (!record) {
      addAudit({
        actorId: user.id,
        actorEmail: user.email,
        action: 'license.activate_failed',
        target: null,
        detail: 'Unknown licence key submitted',
        ip,
      });
      res.status(404).json({
        error: 'That licence key was not found. Check the key and try again.',
        code: 'KEY_NOT_FOUND',
      });
      return;
    }
    if (record.status === 'REVOKED') {
      res.status(410).json({ error: 'That licence key has been cancelled by the owner.', code: 'KEY_REVOKED' });
      return;
    }
    if (record.status === 'USED' && record.usedBy !== user.id) {
      res.status(409).json({
        error: 'That licence key has already been activated on another account.',
        code: 'KEY_TAKEN',
      });
      return;
    }

    const now = new Date().toISOString();
    updateKey(record.id, { status: 'USED', usedBy: user.id, usedAt: record.usedAt ?? now });
    const license = issueLifetimeLicense({
      userId: user.id,
      actorEmail: user.email,
      notes: `Activated with licence key ${key}`,
      source: 'MANUAL',
      key,
    });
    addAudit({
      actorId: user.id,
      actorEmail: user.email,
      action: 'license.self_activated',
      target: user.id,
      detail: `Customer redeemed licence key ${key}`,
      ip,
    });
    res.json({ license: licenceView(license), key });
  });

  return router;
}
