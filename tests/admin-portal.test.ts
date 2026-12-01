import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';

// Configuration is read at import time, so the isolated data directory and the
// portal secret must be in place before the server modules are loaded.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sri-admin-portal-'));
process.env.DATA_DIR = dataDir;
process.env.ADMIN_EMAIL = 'owner@srintelligence.test';
process.env.ADMIN_PASSWORD = 'OwnerPassw0rd!2026';
process.env.ADMIN_PORTAL_PASSWORD = 'admin123';
process.env.GEMINI_API_KEY = '';

let app: Express;

function fromIp(value: string) {
  return { 'X-Forwarded-For': value };
}

beforeAll(async () => {
  const mod = await import('../server/index.js');
  app = mod.createApp();
});

afterAll(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('administrator portal', () => {
  it('rejects an incorrect secret and issues no session', async () => {
    const agent = request.agent(app);
    const res = await agent.post('/api/admin/session').set(fromIp('10.9.0.1')).send({ password: 'not-the-secret' });

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
    expect(res.body.user).toBeUndefined();

    const me = await agent.get('/api/auth/me').set(fromIp('10.9.0.1'));
    expect(me.body.user).toBeNull();
  });

  it('keeps administrator endpoints closed to customers', async () => {
    const customer = request.agent(app);
    const registered = await customer.post('/api/auth/register').set(fromIp('10.9.0.2')).send({
      fullName: 'Portal Outsider',
      email: 'outsider@srintelligence.test',
      password: 'CustomerPass123',
      whatsapp: '0721234500',
    });
    expect(registered.status).toBe(201);

    const res = await customer.get('/api/admin/customers').set(fromIp('10.9.0.2'));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ADMIN_REQUIRED');
  });

  it('signs the owner in with the portal secret and generates a lifetime licence', async () => {
    const admin = request.agent(app);
    const signIn = await admin.post('/api/admin/session').set(fromIp('10.9.0.3')).send({ password: 'admin123' });

    expect(signIn.status).toBe(200);
    expect(signIn.body.user.role).toBe('ADMIN');
    expect(signIn.body.user.email).toBe('owner@srintelligence.test');

    const customer = request.agent(app);
    const registered = await customer.post('/api/auth/register').set(fromIp('10.9.0.4')).send({
      fullName: 'Portal Customer',
      email: 'portal.customer@srintelligence.test',
      password: 'CustomerPass123',
      whatsapp: '0721234567',
    });
    expect(registered.status).toBe(201);
    const userId = registered.body.user.id as string;

    const generated = await admin.post('/api/admin/licenses/generate').send({ userId });
    expect(generated.status).toBe(201);
    expect(generated.body.license.status).toBe('ACTIVE');
    expect(generated.body.license.lifetime).toBe(true);
    expect(generated.body.license.key).toMatch(/^SRI-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // The customer's own session now reports the activated lifetime licence.
    const me = await customer.get('/api/auth/me').set(fromIp('10.9.0.4'));
    expect(me.body.licenseActive).toBe(true);
    expect(me.body.license.key).toBe(generated.body.license.key);
  });

  it('rate limits repeated portal attempts', async () => {
    const agent = request.agent(app);
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const res = await agent
        .post('/api/admin/session')
        .set(fromIp('10.9.0.9'))
        .send({ password: `guess-${attempt}` });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 401]);

    const blocked = await agent.post('/api/admin/session').set(fromIp('10.9.0.9')).send({ password: 'admin123' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('RATE_LIMITED');
  });
});
