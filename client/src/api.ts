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

export const api = {
  config: () => request<AppConfig>('/api/config'),

  me: () => request<{ user: User | null }>('/api/auth/me'),
  register: (body: { fullName: string; email: string; password: string; whatsapp: string }) =>
    request<{ user: User }>('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  login: (body: { email: string; password: string }) =>
    request<{ user: User }>('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  logout: () => request<{ ok: true }>('/api/auth/logout', { method: 'POST' }),

  payments: () => request<{ payments: Payment[]; bank: AppConfig['brand']['bank']; whatsappUrl: string }>('/api/payments'),
  submitPayment: (form: FormData) => request<{ payment: Payment }>('/api/payments', { method: 'POST', body: form }),
  whatsappLink: (paymentId: string) =>
    request<{ whatsappUrl: string }>(`/api/payments/${paymentId}/whatsapp`, { method: 'POST' }),

  scan: (form: FormData) =>
    request<{ scan: ScanRecord; report: AnalysisReport }>('/api/scan', { method: 'POST', body: form }),
  scans: (limit = 20, offset = 0) =>
    request<{ scans: ScanRecord[]; total: number }>(`/api/scans?limit=${limit}&offset=${offset}`),
  scanById: (id: string) => request<{ scan: ScanRecord; report: AnalysisReport }>(`/api/scans/${id}`),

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
      customers: (User & { payments: number; latestPaymentStatus: string | null })[];
    }>('/api/admin/customers'),
  adminPayments: () => request<{ payments: Payment[] }>('/api/admin/payments'),
  verifyPayment: (id: string, body: { note?: string; licenseKey?: string }) =>
    request<{ payment: { id: string; status: string }; license: { key: string } | null }>(
      `/api/admin/payments/${id}/verify`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  rejectPayment: (id: string, reason: string) =>
    request<{ payment: { id: string; status: string } }>(`/api/admin/payments/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  adminLicenses: () =>
    request<{ licenses: { key: string; status: string; userId?: string; customer: { id: string; fullName: string; email: string } | null }[] }>(
      '/api/admin/licenses',
    ),
  generateLicense: (userId: string, notes?: string) =>
    request<{ license: { key: string } }>('/api/admin/licenses/generate', {
      method: 'POST',
      body: JSON.stringify({ userId, notes }),
    }),
  assignLicense: (userId: string, key: string) =>
    request<{ license: { key: string } }>('/api/admin/licenses/assign', {
      method: 'POST',
      body: JSON.stringify({ userId, key }),
    }),
  suspendLicense: (userId: string, reason: string) =>
    request<{ license: { key: string } }>(`/api/admin/licenses/${userId}/suspend`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  revokeLicense: (userId: string, reason: string) =>
    request<{ license: { key: string } }>(`/api/admin/licenses/${userId}/revoke`, {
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
