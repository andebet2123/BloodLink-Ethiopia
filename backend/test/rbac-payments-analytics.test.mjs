import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createBloodLinkApp } from '../scripts/dev-server.mjs';
import { PaymentService } from '../src/core/payments.mjs';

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

describe('Hierarchical RBAC, Soft-Delete, Pluggable Payments, Alerts & 5-Dimension Analytics', () => {
  before(async () => {
    const app = createBloodLinkApp();
    server = app.server;
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('enforces Hierarchical RBAC: Admin cannot create/modify/delete Super Admin or Admin; last Super Admin protected', async () => {
    const admin = await loginEmail('admin@bloodlink.et');
    const sa = await loginEmail('superadmin@bloodlink.et');

    // Admin blocked from creating ADMIN or SUPER_ADMIN
    const mkAdminDenied = await fetch(`${baseUrl}/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.data.accessToken}` },
      body: JSON.stringify({ fullName: 'Rogue Admin', email: 'rogue@bloodlink.et', phone: '+251911555551', role: 'ADMIN' }),
    });
    assert.equal(mkAdminDenied.status, 403);

    // Admin CAN create lower operational role (VOLUNTEER)
    const mkVolOk = await fetch(`${baseUrl}/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.data.accessToken}` },
      body: JSON.stringify({ fullName: 'Ops Volunteer', email: 'opsvol@bloodlink.et', phone: '+251911555552', role: 'VOLUNTEER' }),
    });
    assert.equal(mkVolOk.status, 201);
    const volId = (await mkVolOk.json()).user.id;

    // Admin blocked from archiving Super Admin
    const delSaDenied = await fetch(`${baseUrl}/admin/users/20000000-0000-4000-8000-000000000001`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${admin.data.accessToken}` },
    });
    assert.equal(delSaDenied.status, 403);

    // Super Admin blocked from deleting last active Super Admin (409 Conflict)
    const delLastSa = await fetch(`${baseUrl}/admin/users/20000000-0000-4000-8000-000000000001`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${sa.data.accessToken}` },
    });
    assert.equal(delLastSa.status, 409);

    // Super Admin soft-deletes & restores lower user
    const softDel = await fetch(`${baseUrl}/admin/users/${volId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${sa.data.accessToken}` },
    });
    assert.equal(softDel.status, 200);
    assert.equal((await softDel.json()).archived, true);

    const restore = await fetch(`${baseUrl}/admin/users/${volId}/restore`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${sa.data.accessToken}` },
    });
    assert.equal(restore.status, 200);
    assert.equal((await restore.json()).restored, true);
  });

  it('supports pluggable sandbox payments, idempotency, forged webhook rejection, card-data blocking & refunds', async () => {
    const donor = await loginEmail('donor@bloodlink.et');
    const sa = await loginEmail('superadmin@bloodlink.et');

    const providers = await (await fetch(`${baseUrl}/payments/providers`)).json();
    assert.ok(providers.providers.length >= 4);
    assert.equal(providers.freeDonationPolicy, true);

    // Block raw card number / CVV
    const badCard = await fetch(`${baseUrl}/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${donor.data.accessToken}` },
      body: JSON.stringify({
        provider: 'CARD_GATEWAY',
        purpose: 'CAMPAIGN_SUPPORT',
        amountEtb: 250,
        idempotencyKey: 'idem-card-bad',
        cardNumber: '4111111111111111',
      }),
    });
    assert.equal(badCard.status, 400);

    // Block charging donors for blood donation
    const badPurpose = await fetch(`${baseUrl}/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${donor.data.accessToken}` },
      body: JSON.stringify({
        provider: 'TELEBIRR',
        purpose: 'BLOOD_FEE',
        amountEtb: 500,
        idempotencyKey: 'idem-blood-fee',
      }),
    });
    assert.equal(badPurpose.status, 400);

    // Idempotent initiation
    const p1 = await fetch(`${baseUrl}/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${donor.data.accessToken}` },
      body: JSON.stringify({
        provider: 'TELEBIRR',
        purpose: 'CAMPAIGN_SUPPORT',
        amountEtb: 500,
        idempotencyKey: 'idem-telebirr-001',
        description: 'Campus drive tents',
      }),
    });
    assert.equal(p1.status, 201);
    const pay = (await p1.json()).payment;

    const pDup = await (await fetch(`${baseUrl}/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${donor.data.accessToken}` },
      body: JSON.stringify({
        provider: 'TELEBIRR',
        purpose: 'CAMPAIGN_SUPPORT',
        amountEtb: 500,
        idempotencyKey: 'idem-telebirr-001',
      }),
    })).json();
    assert.equal(pDup.deduplicated, true);
    assert.equal(pDup.payment.id, pay.id);

    // Reject forged webhook signature
    const forged = await fetch(`${baseUrl}/payments/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-BloodLink-Signature': 'forged-sig' },
      body: JSON.stringify({ txRef: pay.txRef, status: 'SUCCESS' }),
    });
    assert.equal(forged.status, 401);

    // Accept valid HMAC-SHA256 webhook signature
    const ps = new PaymentService();
    const validSig = ps.signEvent({ txRef: pay.txRef, status: 'SUCCESS', amountEtb: pay.amountEtb });
    const hookOk = await fetch(`${baseUrl}/payments/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-BloodLink-Signature': validSig },
      body: JSON.stringify({ txRef: pay.txRef, status: 'SUCCESS' }),
    });
    assert.equal(hookOk.status, 200);
    assert.equal((await hookOk.json()).payment.status, 'SUCCESS');

    // Refund by Super Admin
    const refRes = await fetch(`${baseUrl}/payments/${pay.id}/refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sa.data.accessToken}` },
      body: JSON.stringify({ reason: 'Duplicate support contribution' }),
    });
    assert.equal(refRes.status, 200);
    assert.equal((await refRes.json()).payment.status, 'REFUNDED');

    // CSV export for payments
    const csvRes = await fetch(`${baseUrl}/reports/export?type=payments&format=csv`, {
      headers: { Authorization: `Bearer ${sa.data.accessToken}` },
    });
    assert.equal(csvRes.status, 200);
    const csv = await csvRes.text();
    assert.ok(csv.includes('txRef') && csv.includes(pay.txRef));
  });

  it('serves Alert Center filters/transitions and all 5 live Analytics dimensions', async () => {
    const sa = await loginEmail('superadmin@bloodlink.et');
    const alertsRes = await (await fetch(`${baseUrl}/alerts?level=CRITICAL&status=PENDING`, {
      headers: { Authorization: `Bearer ${sa.data.accessToken}` },
    })).json();
    assert.ok(alertsRes.alerts.length >= 1);
    const aid = alertsRes.alerts[0].id;

    const confirmRes = await fetch(`${baseUrl}/alerts/${aid}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sa.data.accessToken}` },
      body: JSON.stringify({ status: 'CONFIRMED' }),
    });
    assert.equal(confirmRes.status, 200);
    assert.equal((await confirmRes.json()).alert.status, 'CONFIRMED');

    const analytics = await (await fetch(`${baseUrl}/analytics/summary?granularity=weekly`, {
      headers: { Authorization: `Bearer ${sa.data.accessToken}` },
    })).json();
    assert.equal(analytics.inventoryAnalytics.byType.length, 8);
    assert.equal(analytics.donationAnalytics.granularity, 'weekly');
    assert.ok(typeof analytics.requestAnalytics.avgFulfillmentHours === 'number');
    assert.ok(typeof analytics.expirationAnalytics.warning3dRbc === 'number');
    assert.ok(typeof analytics.financialAnalytics.totalRevenueEtb === 'number');
  });
});
