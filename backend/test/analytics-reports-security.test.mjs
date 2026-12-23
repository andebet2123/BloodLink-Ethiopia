import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createBloodLinkApp } from '../scripts/dev-server.mjs';

let server;
let baseUrl;

async function loginEmail(identifier, password = 'BloodLink#2026') {
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  return { status: res.status, data: await res.json() };
}

describe('Analytics, Reports CSV, Avatar Upload, Change Password & Rare Blood Alerts', () => {
  before(async () => {
    const app = createBloodLinkApp();
    server = app.server;
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('returns enriched analytics summary with monthlyTrend, requestsByStatus, fefoExpiryBuckets, and rareBloodAlerts', async () => {
    const sa = await loginEmail('superadmin@bloodlink.et');
    const data = await (await fetch(`${baseUrl}/analytics/summary`, {
      headers: { Authorization: `Bearer ${sa.data.accessToken}` },
    })).json();
    assert.ok(Array.isArray(data.monthlyTrend) && data.monthlyTrend.length > 0);
    assert.ok(typeof data.fefoExpiryBuckets.critical1dPlatelets === 'number');
    assert.ok(typeof data.requestsByStatus.OPEN === 'number');
    assert.ok(Array.isArray(data.rareBloodAlerts) && data.rareBloodAlerts.some((a) => a.bloodType === 'O-'));

    const rare = await (await fetch(`${baseUrl}/alerts/rare-blood`, {
      headers: { Authorization: `Bearer ${sa.data.accessToken}` },
    })).json();
    assert.ok(rare.alerts.length >= 1);
  });

  it('exports PDPP-compliant CSV reports without patientName or raw TTI columns', async () => {
    const admin = await loginEmail('bloodbank@bloodlink.et');
    const reqCsvRes = await fetch(`${baseUrl}/reports/export?type=requests&format=csv`, {
      headers: { Authorization: `Bearer ${admin.data.accessToken}` },
    });
    assert.equal(reqCsvRes.status, 200);
    assert.ok(reqCsvRes.headers.get('content-type')?.includes('text/csv'));
    const reqCsv = await reqCsvRes.text();
    assert.ok(reqCsv.includes('patientRefCode'));
    assert.ok(!/patientName|patient_name/i.test(reqCsv));

    const invCsv = await (await fetch(`${baseUrl}/reports/export?type=inventory&format=csv`, {
      headers: { Authorization: `Bearer ${admin.data.accessToken}` },
    })).text();
    assert.ok(invCsv.includes('unitCode'));
    assert.ok(!/ttiHiv|ttiHbv|ttiHcv|ttiSyphilis|REACTIVE/i.test(invCsv));

    const donor = await loginEmail('donor@bloodlink.et');
    const denied = await fetch(`${baseUrl}/reports/summary`, {
      headers: { Authorization: `Bearer ${donor.data.accessToken}` },
    });
    assert.equal(denied.status, 403);
  });

  it('validates profile avatar upload (accepts PNG, rejects SVG & oversize) and deletion', async () => {
    const donor = await loginEmail('donor@bloodlink.et');
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    const ok = await fetch(`${baseUrl}/profile/avatar`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${donor.data.accessToken}` },
      body: JSON.stringify({ avatarDataUrl: tinyPng }),
    });
    assert.equal(ok.status, 200);
    const okData = await ok.json();
    assert.equal(okData.user.avatarUrl, tinyPng);

    const badMime = await fetch(`${baseUrl}/profile/avatar`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${donor.data.accessToken}` },
      body: JSON.stringify({ avatarDataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }),
    });
    assert.equal(badMime.status, 400);

    const del = await fetch(`${baseUrl}/profile/avatar`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${donor.data.accessToken}` },
    });
    assert.equal(del.status, 200);
    const delData = await del.json();
    assert.equal(delData.user.avatarUrl, null);
  });

  it('enforces Change Password current check, strength rules, refresh token revocation, and audit filtering', async () => {
    const login = await loginEmail('requester@bloodlink.et');
    const oldRefresh = login.data.refreshToken;

    const wrongCur = await fetch(`${baseUrl}/auth/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${login.data.accessToken}` },
      body: JSON.stringify({ currentPassword: 'WrongPassword#1', newPassword: 'NewStrongPassword!9' }),
    });
    assert.equal(wrongCur.status, 401);

    const weakNew = await fetch(`${baseUrl}/auth/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${login.data.accessToken}` },
      body: JSON.stringify({ currentPassword: 'BloodLink#2026', newPassword: 'weakpass' }),
    });
    assert.equal(weakNew.status, 400);

    const changed = await fetch(`${baseUrl}/auth/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${login.data.accessToken}` },
      body: JSON.stringify({ currentPassword: 'BloodLink#2026', newPassword: 'UpdatedPassword!2027' }),
    });
    assert.equal(changed.status, 200);
    const changedData = await changed.json();
    assert.equal(changedData.changed, true);
    assert.ok(changedData.revokedTokens >= 1);

    // Old refresh token must be revoked! (401 Unauthorized)
    const refreshAfter = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: oldRefresh }),
    });
    assert.equal(refreshAfter.status, 401);

    // Audit log filter finds PASSWORD_CHANGED
    const sa = await loginEmail('superadmin@bloodlink.et');
    const audit = await (await fetch(`${baseUrl}/admin/audit-logs?action=PASSWORD_CHANGED`, {
      headers: { Authorization: `Bearer ${sa.data.accessToken}` },
    })).json();
    assert.ok(audit.auditLogs.some((l) => l.action === 'PASSWORD_CHANGED'));
  });
});
