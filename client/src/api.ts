import type {
  AdminMetrics,
  AnalysisReport,
  AppConfig,
  AuditEntry,
  Payment,
  ScanRecord,
  User,
} from './types';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code = 'ERROR') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers ?? {}),
    },
  });

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const body = payload as { error?: string; code?: string } | null;
    throw new ApiError(body?.error || `Request failed (${response.status})`, response.status, body?.code || 'ERROR');
  }
  return payload as T;
}

interface RawUser {
  id: string;
  fullName: string;
  email: string;
  whatsapp: string;
  role: 'CUSTOMER' | 'ADMIN';
  createdAt: string;
}

interface RawLicense {
  id?: string;
  key: string | null;
  status: 'NONE' | 'ACTIVE' | 'SUSPENDED' | 'REVOKED';
  lifetime: boolean;
  source?: 'MANUAL' | 'PORTAL';
  issuedAt: string | null;
  activatedAt: string | null;
  suspendedAt?: string | null;
  revokedAt?: string | null;
  notes?: string;
}

interface RawSession {
  user: RawUser | null;
  license: RawLicense | null;
  licenseActive?: boolean;
  payments?: { status: string }[];
}

function toUser(raw: RawSession): User | null {
  if (!raw.user) return null;
  const latest = raw.payments?.[0]?.status ?? null;
  const paymentStatus: User['paymentStatus'] =
    latest === 'VERIFIED' || latest === 'REJECTED' || latest === 'SUBMITTED' ? latest : 'NONE';
  const license = raw.license && raw.license.status !== 'NONE' ? raw.license : null;
  return {
    ...raw.user,
    license,
    licenseActive: Boolean(raw.licenseActive ?? (license?.status === 'ACTIVE' && license.lifetime)),
    paymentStatus,
    scans: 0,
  };
}

export interface PaymentInstructions {
  priceCents: number;
  priceLabel: string;
  currency: string;
  bank: AppConfig['brand']['bank'];
  whatsapp: string;
  whatsappDisplay: string;
  instructions: string[];
  securityNote: string;
}

export interface ProofResult {
  payment: { id: string; reference: string; status: string; submittedAt: string };
  whatsappUrl: string;
  message: string;
}

export const api = {
  config: () => request<AppConfig>('/api/config'),

  me: async () => {
    const raw = await request<RawSession>('/api/auth/me');
    return { user: toUser(raw) };
  },
  register: async (body: { fullName: string; email: string; password: string; whatsapp: string }) => {
    const raw = await request<RawSession>('/api/auth/register', { method: 'POST', body: JSON.stringify(body) });
    return { user: toUser(raw) as User };
  },
  login: async (body: { email: string; password: string }) => {
    const raw = await request<RawSession>('/api/auth/login', { method: 'POST', body: JSON.stringify(body) });
    return { user: toUser(raw) as User };
  },
  /** Administrator portal sign-in: the secret is verified server-side only. */
  adminSignIn: async (password: string) => {
    const raw = await request<RawSession>('/api/admin/session', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
    return { user: toUser(raw) as User };
  },
  logout: () => request<{ ok: true }>('/api/auth/logout', { method: 'POST' }),

  paymentInstructions: () => request<PaymentInstructions>('/api/payments/instructions'),
  myPayments: () => request<{ payments: Payment[] }>('/api/payments/mine'),
  submitProof: (form: FormData) => request<ProofResult>('/api/payments/proof', { method: 'POST', body: form }),

  /** Redeem a licence key issued by the owner; unlocks every premium feature. */
  activateLicense: (key: string) =>
    request<{ license: RawLicense; key: string }>('/api/license/activate', {
      method: 'POST',
      body: JSON.stringify({ key }),
    }),

  scan: (form: FormData) => request<{ scan: ScanRecord; report: AnalysisReport }>('/api/scan', { method: 'POST', body: form }),
  scans: (limit = 20, offset = 0) =>
    request<{ scans: ScanRecord[]; total: number }>(`/api/scans?limit=${limit}&offset=${offset}`),
  scanById: (id: string) => request<{ scan: ScanRecord; report: AnalysisReport }>(`/api/scans/${encodeURIComponent(id)}`),

  adminMetrics: () =>
    request<{
      metrics: AdminMetrics;
      priceCents: number;
      geminiConfigured: boolean;
      licensePortalUrl: string;
      licensePortalSecretConfigured: boolean;
    }>('/api/admin/metrics'),
  adminCustomers: () =>
    request<{
      customers: {
        id: string;
        fullName: string;
        email: string;
        whatsapp: string;
        role: 'CUSTOMER' | 'ADMIN';
        createdAt: string;
        license: RawLicense | null;
        payments: number;
        latestPaymentStatus: string | null;
        scans: number;
      }[];
    }>('/api/admin/customers'),
  adminPayments: (status?: string) =>
    request<{ payments: Payment[] }>(`/api/admin/payments${status ? `?status=${status}` : ''}`),
  verifyPayment: (id: string, body: { note?: string; licenseKey?: string }) =>
    request<{ payment: { id: string; status: string }; license: RawLicense | null }>(
      `/api/admin/payments/${encodeURIComponent(id)}/verify`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  rejectPayment: (id: string, reason: string) =>
    request<{ payment: { id: string; status: string } }>(`/api/admin/payments/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  adminLicenses: () =>
    request<{ licenses: (RawLicense & { customer: { id: string; fullName: string; email: string } | null })[] }>(
      '/api/admin/licenses',
    ),
  generateLicense: (userId: string, notes?: string) =>
    request<{ license: RawLicense }>('/api/admin/licenses/generate', {
      method: 'POST',
      body: JSON.stringify({ userId, notes }),
    }),
  assignLicense: (userId: string, key: string) =>
    request<{ license: RawLicense }>('/api/admin/licenses/assign', {
      method: 'POST',
      body: JSON.stringify({ userId, key }),
    }),
  adminKeys: () =>
    request<{
      keys: {
        id: string;
        key: string;
        status: 'UNUSED' | 'USED' | 'REVOKED';
        createdAt: string;
        usedBy: string | null;
        usedAt: string | null;
        note: string;
      }[];
    }>('/api/admin/keys'),
  generateKeys: (count = 1, note?: string) =>
    request<{ keys: { id: string; key: string; status: string; createdAt: string; usedBy: string | null; usedAt: string | null }[] }>(
      '/api/admin/keys',
      { method: 'POST', body: JSON.stringify({ count, note }) },
    ),
  revokeKey: (id: string) =>
    request<{ key: { id: string; key: string; status: string } }>(`/api/admin/keys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  suspendLicense: (userId: string, reason: string) =>
    request<{ license: RawLicense }>(`/api/admin/licenses/${encodeURIComponent(userId)}/suspend`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  revokeLicense: (userId: string, reason: string) =>
    request<{ license: RawLicense }>(`/api/admin/licenses/${encodeURIComponent(userId)}/revoke`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  adminScans: () => request<{ scans: ScanRecord[]; total: number }>('/api/admin/scans'),
  adminAudits: () => request<{ audits: AuditEntry[] }>('/api/admin/audits'),
  adminSettings: () =>
    request<{ settings: { licensePortalUrl: string }; licensePortalSecretConfigured: boolean; instructions: string[] }>(
      '/api/admin/settings',
    ),
  saveSettings: (licensePortalUrl: string) =>
    request<{ settings: { licensePortalUrl: string } }>('/api/admin/settings', {
      method: 'POST',
      body: JSON.stringify({ licensePortalUrl }),
    }),
};

export function money(cents: number): string {
  return `R${(cents / 100).toFixed(2).replace(/\.00$/, '')}`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' });
}

export function copyText(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(value);
  const area = document.createElement('textarea');
  area.value = value;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  document.execCommand('copy');
  document.body.removeChild(area);
  return Promise.resolve();
}
