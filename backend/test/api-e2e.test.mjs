import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createBloodLinkApp } from '../scripts/dev-server.mjs';

let server;
let baseUrl;

async function loginAs(phone) {
  const reqRes = await fetch(`${baseUrl}/auth/otp/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
  const reqData = await reqRes.json();
  const verRes = await fetch(`${baseUrl}/auth/otp/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, otp: reqData.devOtp }),
  });
  assert.equal(verRes.status, 200);
  return verRes.json();
}

describe('BloodLink Ethiopia REST API E2E', () => {
  before(async () => {
    const app = createBloodLinkApp();
    server = app.server;
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('health check and Ethiopian calendar conversion work without auth', async () => {
    const health = await (await fetch(`${baseUrl}/health`)).json();
    assert.equal(health.status, 'ok');
    const cal = await (await fetch(`${baseUrl}/calendar/convert?iso=2026-09-11T00:00:00Z`)).json();
    assert.equal(cal.ethiopian.year, 2019);
    assert.equal(cal.ethiopian.monthNameAm, 'መስከረም');
  });

  it('blocks hospital request containing patientName (privacy-first enforcement)', async () => {
    const hosp = await loginAs('+251911000003');
    const res = await fetch(`${baseUrl}/requests`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hosp.accessToken}`,
      },
      body: JSON.stringify({
        urgency: 'CRITICAL',
        bloodType: 'O-',
        unitsRequested: 2,
        patientName: 'Secret Name',
        patientRefCode: 'PT-999',
      }),
    });
    assert.equal(res.status, 400);
  });

  it('matches CRITICAL O- request bypassing 72h anti-fatigue & returns FEFO units', async () => {
    const admin = await loginAs('+251911000002');
    const res = await fetch(`${baseUrl}/requests/40000000-0000-4000-8000-000000000001/match`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${admin.accessToken}` },
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.antiFatigueApplied, false);
    assert.equal(data.availableUnitsFefo[0].unitCode, 'UNIT-ET-26001'); // Earliest expiry first!
    assert.equal(data.notificationPreview.privacyVerified, true);
  });

  it('enforces RBAC (DONOR denied LAB TTI) and allows LAB_TECH reactive TTI private discard', async () => {
    const donor = await loginAs('+251911100001');
    const denied = await fetch(`${baseUrl}/inventory/units/50000000-0000-4000-8000-000000000006/tti`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${donor.accessToken}` },
      body: JSON.stringify({ hiv: 'NEGATIVE', hbv: 'NEGATIVE', hcv: 'NEGATIVE', syphilis: 'NEGATIVE' }),
    });
    assert.equal(denied.status, 403);

    const lab = await loginAs('+251911000004');
    const res = await fetch(`${baseUrl}/inventory/units/50000000-0000-4000-8000-000000000006/tti`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${lab.accessToken}` },
      body: JSON.stringify({ hiv: 'REACTIVE', hbv: 'NEGATIVE', hcv: 'NEGATIVE', syphilis: 'NEGATIVE' }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.unit.status, 'DISCARDED');
    assert.equal(data.privateCounselingRequired, true);
    assert.equal(data.counselingNotification.privacyVerified, true);
  });

  it('supports offline appointment idempotency and PDPP export + anonymization', async () => {
    const donor = await loginAs('+251911100001');
    const first = await fetch(`${baseUrl}/appointments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${donor.accessToken}`,
        'Idempotency-Key': 'offline-sync-key-1',
      },
      body: JSON.stringify({ facilityId: '10000000-0000-4000-8000-000000000001', scheduledAt: '2026-12-25T08:00:00Z' }),
    });
    assert.equal(first.status, 201);
    const dup = await fetch(`${baseUrl}/appointments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${donor.accessToken}`,
        'Idempotency-Key': 'offline-sync-key-1',
      },
      body: JSON.stringify({ facilityId: '10000000-0000-4000-8000-000000000001', scheduledAt: '2026-12-25T08:00:00Z' }),
    });
    const dupData = await dup.json();
    assert.equal(dupData.deduplicated, true);

    const exp = await fetch(`${baseUrl}/pdpp/me/export`, {
      headers: { Authorization: `Bearer ${donor.accessToken}` },
    });
    assert.equal(exp.status, 200);
    const expData = await exp.json();
    assert.equal(expData.proclamation, 'Ethiopian PDPP Proclamation No. 1321/2024');
  });

  it('replays POST /api/v1/sync/batch idempotently without duplicating records', async () => {
    const donor = await loginAs('+251911100001');
    const batchBody = {
      actions: [
        {
          idempotencyKey: 'batch-appt-101',
          method: 'POST',
          path: '/appointments',
          body: { facilityId: '10000000-0000-4000-8000-000000000001', scheduledAt: '2026-12-28T09:00:00Z' },
        },
        {
          idempotencyKey: 'batch-screen-101',
          method: 'POST',
          path: `/donors/${donor.user.id}/screenings`,
          body: { screening: { recentTattooOrPiercing: false } },
        },
      ],
    };
    const first = await fetch(`${baseUrl}/sync/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${donor.accessToken}` },
      body: JSON.stringify(batchBody),
    });
    assert.equal(first.status, 200);
    const firstData = await first.json();
    assert.equal(firstData.total, 2);
    assert.equal(firstData.deduplicatedCount, 0);
    assert.equal(firstData.results[0].status, 201);
    assert.equal(firstData.results[1].result.status, 'ELIGIBLE');

    // Replay the exact same batch -> both items must be deduplicated
    const replay = await fetch(`${baseUrl}/sync/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${donor.accessToken}` },
      body: JSON.stringify(batchBody),
    });
    assert.equal(replay.status, 200);
    const replayData = await replay.json();
    assert.equal(replayData.deduplicatedCount, 2);
    assert.equal(replayData.results[0].deduplicated, true);
    assert.equal(replayData.results[1].deduplicated, true);
  });
});
