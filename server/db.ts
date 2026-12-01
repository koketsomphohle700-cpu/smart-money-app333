import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import type { AnalysisReport, Signal, Direction } from './engine/types.js';

/* ------------------------------------------------------------------ *
 * Record shapes
 * ------------------------------------------------------------------ */

export type Role = 'CUSTOMER' | 'ADMIN';

export interface UserRecord {
  id: string;
  fullName: string;
  email: string;
  whatsapp: string;
  passwordHash: string;
  role: Role;
  createdAt: string;
  updatedAt: string;
}

export type LicenseStatus = 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'REVOKED';

export interface LicenseRecord {
  id: string;
  userId: string;
  key: string;
  status: LicenseStatus;
  /** Lifetime licences carry no expiry date by design. */
  lifetime: true;
  source: 'MANUAL' | 'PORTAL';
  issuedAt: string;
  activatedAt: string | null;
  suspendedAt: string | null;
  revokedAt: string | null;
  notes: string;
  issuedBy: string | null;
}

export type LicenseKeyStatus = 'UNUSED' | 'USED' | 'REVOKED';

/**
 * A pre-generated licence key the owner hands to a customer. The customer
 * redeems it from their own dashboard, which binds it to their account.
 */
export interface LicenseKeyRecord {
  id: string;
  key: string;
  status: LicenseKeyStatus;
  createdAt: string;
  createdBy: string | null;
  usedBy: string | null;
  usedAt: string | null;
  note: string;
}

export type PaymentStatus = 'SUBMITTED' | 'VERIFIED' | 'REJECTED';

export interface PaymentRecord {
  id: string;
  userId: string;
  reference: string;
  amountCents: number;
  bank: string;
  accountNumber: string;
  status: PaymentStatus;
  proofFile: string | null;
  proofMime: string | null;
  proofName: string | null;
  proofBytes: number;
  note: string;
  submittedAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  rejectionReason: string | null;
}

export type ScanSource = 'OHLC' | 'SCREENSHOT' | 'MIXED';

export interface ScanIndexRecord {
  id: string;
  userId: string;
  instrument: string;
  broker: string | null;
  createdAt: string;
  signal: Signal;
  bias: Direction;
  confidence: number;
  source: ScanSource;
  timeframes: string[];
}

export interface AuditRecord {
  id: string;
  at: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  target: string | null;
  detail: string;
  ip: string | null;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
  userAgent: string | null;
  ip: string | null;
}

export interface SettingsState {
  /** Optional override for the owner's existing licence portal endpoint (non-secret). */
  licensePortalUrl: string;
  updatedAt: string | null;
  updatedBy: string | null;
}

interface Database {
  version: number;
  users: UserRecord[];
  licenses: LicenseRecord[];
  keys: LicenseKeyRecord[];
  payments: PaymentRecord[];
  scans: ScanIndexRecord[];
  audits: AuditRecord[];
  sessions: SessionRecord[];
  settings: SettingsState;
}

/* ------------------------------------------------------------------ *
 * Storage engine: atomic, synchronous JSON document store.
 * Small, dependency-free and portable across Alpine/Node images.
 * ------------------------------------------------------------------ */

const emptyDb = (): Database => ({
  version: 1,
  users: [],
  licenses: [],
  keys: [],
  payments: [],
  scans: [],
  audits: [],
  sessions: [],
  settings: { licensePortalUrl: '', updatedAt: null, updatedBy: null },
});

let db: Database = emptyDb();
let loaded = false;

function scansDir(): string {
  return path.join(config.dataDir, 'scans');
}

function ensureDirs(): void {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  fs.mkdirSync(scansDir(), { recursive: true });
}

export function initDb(): void {
  if (loaded) return;
  ensureDirs();
  if (fs.existsSync(config.dbFile)) {
    try {
      const raw = JSON.parse(fs.readFileSync(config.dbFile, 'utf8')) as Partial<Database>;
      db = { ...emptyDb(), ...raw };
      // Older documents predate some collections; never leave one undefined.
      db.users = Array.isArray(raw.users) ? raw.users : [];
      db.licenses = Array.isArray(raw.licenses) ? raw.licenses : [];
      db.keys = Array.isArray(raw.keys) ? raw.keys : [];
      db.payments = Array.isArray(raw.payments) ? raw.payments : [];
      db.scans = Array.isArray(raw.scans) ? raw.scans : [];
      db.audits = Array.isArray(raw.audits) ? raw.audits : [];
      db.sessions = Array.isArray(raw.sessions) ? raw.sessions : [];
      db.settings = { ...emptyDb().settings, ...(raw.settings ?? {}) };
    } catch (error) {
      // Keep the corrupt file for forensics instead of silently discarding records.
      const backup = `${config.dbFile}.corrupt-${Date.now()}`;
      fs.copyFileSync(config.dbFile, backup);
      console.error(`[db] unreadable database, backed up to ${backup}`, error);
      db = emptyDb();
    }
  }
  loaded = true;
  persist();
}

function persist(): void {
  ensureDirs();
  const tmp = `${config.dbFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, config.dbFile);
}

function touch(): void {
  persist();
}

/* ------------------------------------------------------------------ *
 * Users
 * ------------------------------------------------------------------ */

export function findUserByEmail(email: string): UserRecord | undefined {
  const target = email.trim().toLowerCase();
  return db.users.find((u) => u.email.toLowerCase() === target);
}

export function findUserById(id: string): UserRecord | undefined {
  return db.users.find((u) => u.id === id);
}

export function createUser(user: UserRecord): UserRecord {
  db.users.push(user);
  touch();
  return user;
}

export function updateUser(id: string, patch: Partial<UserRecord>): UserRecord | undefined {
  const user = findUserById(id);
  if (!user) return undefined;
  Object.assign(user, patch, { updatedAt: new Date().toISOString() });
  touch();
  return user;
}

export function listUsers(): UserRecord[] {
  return [...db.users].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/* ------------------------------------------------------------------ *
 * Licences
 * ------------------------------------------------------------------ */

export function findLicenseByUser(userId: string): LicenseRecord | undefined {
  return db.licenses.find((l) => l.userId === userId);
}

export function findLicenseByKey(key: string): LicenseRecord | undefined {
  const target = key.trim().toUpperCase();
  return db.licenses.find((l) => l.key.toUpperCase() === target);
}

export function listLicenses(): LicenseRecord[] {
  return [...db.licenses].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
}

export function saveLicense(record: LicenseRecord): LicenseRecord {
  const idx = db.licenses.findIndex((l) => l.id === record.id);
  if (idx >= 0) db.licenses[idx] = record;
  else db.licenses.push(record);
  touch();
  return record;
}

/** True only for an active, non-revoked, non-suspended lifetime licence. */
export function licenseIsUsable(record: LicenseRecord | undefined): boolean {
  return Boolean(record && record.status === 'ACTIVE' && record.lifetime === true);
}

/* ------------------------------------------------------------------ *
 * Handout licence keys (generated by the owner, redeemed by customers)
 * ------------------------------------------------------------------ */

export function createKey(record: LicenseKeyRecord): LicenseKeyRecord {
  db.keys.push(record);
  touch();
  return record;
}

export function getKey(id: string): LicenseKeyRecord | undefined {
  return db.keys.find((k) => k.id === id);
}

export function findKeyByValue(key: string): LicenseKeyRecord | undefined {
  const target = key.trim().toUpperCase();
  return db.keys.find((k) => k.key.toUpperCase() === target);
}

export function updateKey(id: string, patch: Partial<LicenseKeyRecord>): LicenseKeyRecord | undefined {
  const record = db.keys.find((k) => k.id === id);
  if (!record) return undefined;
  Object.assign(record, patch);
  touch();
  return record;
}

export function listKeys(): LicenseKeyRecord[] {
  return [...db.keys].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/* ------------------------------------------------------------------ *
 * Payments
 * ------------------------------------------------------------------ */

export function createPayment(record: PaymentRecord): PaymentRecord {
  db.payments.push(record);
  touch();
  return record;
}

export function updatePayment(id: string, patch: Partial<PaymentRecord>): PaymentRecord | undefined {
  const payment = db.payments.find((p) => p.id === id);
  if (!payment) return undefined;
  Object.assign(payment, patch);
  touch();
  return payment;
}

export function getPayment(id: string): PaymentRecord | undefined {
  return db.payments.find((p) => p.id === id);
}

export function listPayments(userId?: string): PaymentRecord[] {
  const rows = userId ? db.payments.filter((p) => p.userId === userId) : [...db.payments];
  return rows.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
}

/* ------------------------------------------------------------------ *
 * Scans (index in db.json, full report in its own file)
 * ------------------------------------------------------------------ */

function scanFile(id: string): string {
  return path.join(scansDir(), `${id}.json`);
}

export function saveScan(record: ScanIndexRecord, report: AnalysisReport): ScanIndexRecord {
  ensureDirs();
  fs.writeFileSync(scanFile(record.id), JSON.stringify(report, null, 2), 'utf8');
  db.scans.push(record);
  touch();
  return record;
}

export function getScanReport(id: string): AnalysisReport | undefined {
  const file = scanFile(id);
  if (!fs.existsSync(file)) return undefined;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as AnalysisReport;
  } catch {
    return undefined;
  }
}

export function getScanRecord(id: string): ScanIndexRecord | undefined {
  return db.scans.find((s) => s.id === id);
}

export function listScans(options: { userId?: string; limit?: number; offset?: number } = {}): ScanIndexRecord[] {
  const rows = options.userId ? db.scans.filter((s) => s.userId === options.userId) : [...db.scans];
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const offset = options.offset ?? 0;
  const limit = options.limit ?? 20;
  return rows.slice(offset, offset + limit);
}

export function countScans(options: { userId?: string } = {}): number {
  return options.userId ? db.scans.filter((s) => s.userId === options.userId).length : db.scans.length;
}

/* ------------------------------------------------------------------ *
 * Audit trail
 * ------------------------------------------------------------------ */

export function addAudit(entry: Omit<AuditRecord, 'id' | 'at'> & { at?: string }): AuditRecord {
  const record: AuditRecord = {
    id: `aud_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    at: entry.at ?? new Date().toISOString(),
    actorId: entry.actorId,
    actorEmail: entry.actorEmail,
    action: entry.action,
    target: entry.target,
    detail: entry.detail,
    ip: entry.ip,
  };
  db.audits.push(record);
  if (db.audits.length > 5000) db.audits = db.audits.slice(-5000);
  touch();
  return record;
}

export function listAudits(limit = 100): AuditRecord[] {
  return [...db.audits].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

/* ------------------------------------------------------------------ *
 * Sessions
 * ------------------------------------------------------------------ */

export function createSession(record: SessionRecord): SessionRecord {
  db.sessions.push(record);
  touch();
  return record;
}

export function findSessionByTokenHash(tokenHash: string): SessionRecord | undefined {
  purgeExpiredSessions();
  return db.sessions.find((s) => s.tokenHash === tokenHash);
}

export function deleteSession(tokenHash: string): void {
  const before = db.sessions.length;
  db.sessions = db.sessions.filter((s) => s.tokenHash !== tokenHash);
  if (db.sessions.length !== before) touch();
}

export function purgeExpiredSessions(): void {
  const now = Date.now();
  const before = db.sessions.length;
  db.sessions = db.sessions.filter((s) => new Date(s.expiresAt).getTime() > now);
  if (db.sessions.length !== before) touch();
}

/* ------------------------------------------------------------------ *
 * Settings
 * ------------------------------------------------------------------ */

export function getSettings(): SettingsState {
  return { ...db.settings };
}

export function updateSettings(patch: Partial<SettingsState>, actorEmail: string): SettingsState {
  db.settings = { ...db.settings, ...patch, updatedAt: new Date().toISOString(), updatedBy: actorEmail };
  touch();
  return getSettings();
}

/* ------------------------------------------------------------------ *
 * Admin metrics
 * ------------------------------------------------------------------ */

export interface AdminMetrics {
  totalCustomers: number;
  activeLicenses: number;
  pendingPayments: number;
  verifiedPayments: number;
  rejectedPayments: number;
  revenueCents: number;
  totalScans: number;
  scansLast7Days: number;
  suspendedLicenses: number;
  revokedLicenses: number;
}

export function adminMetrics(): AdminMetrics {
  const customers = db.users.filter((u) => u.role === 'CUSTOMER');
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  return {
    totalCustomers: customers.length,
    activeLicenses: db.licenses.filter((l) => l.status === 'ACTIVE').length,
    pendingPayments: db.payments.filter((p) => p.status === 'SUBMITTED').length,
    verifiedPayments: db.payments.filter((p) => p.status === 'VERIFIED').length,
    rejectedPayments: db.payments.filter((p) => p.status === 'REJECTED').length,
    revenueCents: db.payments
      .filter((p) => p.status === 'VERIFIED')
      .reduce((sum, p) => sum + p.amountCents, 0),
    totalScans: db.scans.length,
    scansLast7Days: db.scans.filter((s) => new Date(s.createdAt).getTime() >= weekAgo).length,
    suspendedLicenses: db.licenses.filter((l) => l.status === 'SUSPENDED').length,
    revokedLicenses: db.licenses.filter((l) => l.status === 'REVOKED').length,
  };
}

/** Test-only helper: reset the in-memory store and delete persisted state. */
export function __resetDbForTests(): void {
  db = emptyDb();
  loaded = false;
  if (fs.existsSync(config.dbFile)) fs.rmSync(config.dbFile, { force: true });
  if (fs.existsSync(scansDir())) fs.rmSync(scansDir(), { recursive: true, force: true });
  if (fs.existsSync(config.uploadsDir)) fs.rmSync(config.uploadsDir, { recursive: true, force: true });
  initDb();
}
