import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createBloodLinkApp } from '../scripts/dev-server.mjs';

let server;
let baseUrl;
let port;

async function loginEmail(identifier, password = 'BloodLink#2026') {
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  return { status: res.status, data: await res.json() };
}

describe('Integration Audit: Security Headers, Cross-Org Isolation, SSE Real-Time & Mobile Sync', () => {
  before(async () => {
    const app = createBloodLinkApp();
    server = app.server;
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
    baseUrl = `http://127.0.0.1:${port}/api/v1`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('sets hardened security headers on API responses', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(res.headers.get('cache-control'), 'no-store');
  });

  it('enforces cross-organization isolation for hospital roles on reports and export', async () => {
    const hosp = await loginEmail('hospital@bloodlink.et');
    // Attempt to access another facility (ENBBS-AA = ...0001 while hospital belongs to TASH = ...0002)
    const deniedSummary = await fetch(`${baseUrl}/reports/summary?facilityId=10000000-0000-4000-8000-000000000004`, {
      headers: { Authorization: `Bearer ${hosp.data.accessToken}` },
    });
    assert.equal(deniedSummary.status, 403);

    const deniedCsv = await fetch(`${baseUrl}/reports/export?type=requests&format=csv&facilityId=10000000-0000-4000-8000-000000000004`, {
      headers: { Authorization: `Bearer ${hosp.data.accessToken}` },
    });
    assert.equal(deniedCsv.status, 403);

    // Own facility allowed
    const ownSummary = await fetch(`${baseUrl}/reports/summary`, {
      headers: { Authorization: `Bearer ${hosp.data.accessToken}` },
    });
    assert.equal(ownSummary.status, 200);
  });

  it('rejects unauthenticated SSE stream and pushes real request.updated events to authenticated subscribers', async () => {
    const noAuth = await fetch(`${baseUrl}/events/stream`);
    assert.equal(noAuth.status, 401);

    const sa = await loginEmail('superadmin@bloodlink.et');
    const hosp = await loginEmail('hospital@bloodlink.et');

    const receivedEvent = await new Promise((resolve, reject) => {
      const req = http.get(
        `http://127.0.0.1:${port}/api/v1/events/stream?token=${encodeURIComponent(sa.data.accessToken)}`,
        (res) => {
          let buf = '';
          res.on('data', async (chunk) => {
            buf += String(chunk);
            if (buf.includes('event: connected') && !buf.includes('TRIGGERED')) {
              buf += 'TRIGGERED';
              await fetch(`${baseUrl}/requests`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hosp.data.accessToken}` },
                body: JSON.stringify({ urgency: 'CRITICAL', bloodType: 'AB-', componentType: 'RBC', unitsRequested: 1, patientRefCode: 'PT-SSE-1' }),
              });
            }
            if (buf.includes('event: request.updated')) {
              req.destroy();
              resolve(buf);
            }
          });
        },
      );
      req.on('error', () => {});
      setTimeout(() => { req.destroy(); reject(new Error('SSE event timeout')); }, 4000);
    });

    assert.ok(receivedEvent.includes('event: request.updated'));
    assert.ok(receivedEvent.includes('AB-'));
  });

  it('completes mobile-to-web sync/batch roundtrip without duplicate creation', async () => {
    const donor = await loginEmail('donor@bloodlink.et');
    const payload = {
      actions: [
        {
          idempotencyKey: 'cross-plat-sync-1',
          method: 'POST',
          path: '/appointments',
          body: { facilityId: '10000000-0000-4000-8000-000000000001', scheduledAt: '2026-12-29T10:00:00Z' },
        },
      ],
    };

    const first = await (await fetch(`${baseUrl}/sync/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${donor.data.accessToken}` },
      body: JSON.stringify(payload),
    })).json();
    assert.equal(first.deduplicatedCount, 0);
    assert.equal(first.results[0].status, 201);

    const replay = await (await fetch(`${baseUrl}/sync/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${donor.data.accessToken}` },
      body: JSON.stringify(payload),
    })).json();
    assert.equal(replay.deduplicatedCount, 1);

    // Donor sees appointment reflected in shared /donor/me API used by Web & Mobile
    const me = await (await fetch(`${baseUrl}/donor/me`, {
      headers: { Authorization: `Bearer ${donor.data.accessToken}` },
    })).json();
    const matched = me.appointments.filter((a) => a.idempotencyKey === 'cross-plat-sync-1');
    assert.equal(matched.length, 1);
  });
});
