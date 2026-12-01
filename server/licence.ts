import { findLicenseByUser, saveLicense, type LicenseRecord } from './db.js';
import { generateLicenseKey, newId } from './security.js';

/** Wire shape for a licence record returned to the client. */
export function licenceView(license: LicenseRecord | undefined) {
  if (!license) return null;
  return {
    id: license.id,
    key: license.key,
    status: license.status,
    lifetime: license.lifetime,
    source: license.source,
    issuedAt: license.issuedAt,
    activatedAt: license.activatedAt,
    suspendedAt: license.suspendedAt,
    revokedAt: license.revokedAt,
    notes: license.notes,
  };
}

/**
 * Issue (or re-issue) a permanent lifetime licence. Lifetime licences never
 * carry an expiry date by design.
 */
export function issueLifetimeLicense(options: {
  userId: string;
  actorEmail: string;
  notes: string;
  source: 'MANUAL' | 'PORTAL';
  key?: string;
}): LicenseRecord {
  const now = new Date().toISOString();
  const existing = findLicenseByUser(options.userId);
  const key = options.key ?? generateLicenseKey();
  const record: LicenseRecord = {
    id: existing?.id ?? newId('lic'),
    userId: options.userId,
    key,
    status: 'ACTIVE',
    lifetime: true,
    source: options.source,
    issuedAt: existing?.issuedAt ?? now,
    activatedAt: now,
    suspendedAt: null,
    revokedAt: null,
    notes: options.notes,
    issuedBy: options.actorEmail,
  };
  return saveLicense(record);
}
