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
  return res.json();
}

describe('Notification System & PDPP Privacy', () => {
  before(async () => {
    const app = createBloodLinkApp();
    server = app.server;
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('auto-emits privacy-safe notifications on blood request, appointment, volunteer, and contact events', async () => {
    // 1. Contact message -> notifies ADMIN & SUPER_ADMIN
    const cRes = await fetch(`${baseUrl}/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Dawit',
        email: 'dawit@example.et',
        subject: 'Drive Question',
        message: 'Asking about hosting a mobile blood donation drive next month.',
      }),
    });
    assert.equal(cRes.status, 201);

    // 2. Hospital blood request -> notifies BLOOD_BANK_ADMIN, ADMIN, SUPER_ADMIN (no patient name!)
    const hosp = await loginEmail('hospital@bloodlink.et');
    await fetch(`${baseUrl}/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hosp.accessToken}` },
      body: JSON.stringify({
        urgency: 'CRITICAL',
        bloodType: 'O-',
        componentType: 'RBC',
        unitsRequested: 2,
        patientRefCode: 'PT-NOTIF-10',
      }),
    });

    // 3. Appointment booked -> notifies donor
    const donor = await loginEmail('donor@bloodlink.et');
    await fetch(`${baseUrl}/appointments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${donor.accessToken}` },
      body: JSON.stringify({
        facilityId: '10000000-0000-4000-8000-000000000001',
        scheduledAt: '2026-12-30T09:00:00Z',
      }),
    });

    // 4. Volunteer registration -> notifies volunteer & BLOOD_BANK_ADMIN
    const vol = await loginEmail('volunteer@bloodlink.et');
    await fetch(`${baseUrl}/campaigns/30000000-0000-4000-8000-000000000001/volunteer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vol.accessToken}` },
      body: JSON.stringify({ roleNote: 'Welcome Desk' }),
    });

    // Check donor unread count & mark one read
    const donorNotifs = await (await fetch(`${baseUrl}/notifications`, {
      headers: { Authorization: `Bearer ${donor.accessToken}` },
    })).json();
    assert.equal(donorNotifs.unreadCount, 1);
    const readOne = await (await fetch(`${baseUrl}/notifications/${donorNotifs.notifications[0].id}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${donor.accessToken}` },
    })).json();
    assert.equal(readOne.unreadCount, 0);
    assert.equal(readOne.notification.isRead, true);

    // Check Super Admin sees contact + blood request notifications & read-all works
    const superAdmin = await loginEmail('superadmin@bloodlink.et');
    const saNotifs = await (await fetch(`${baseUrl}/notifications`, {
      headers: { Authorization: `Bearer ${superAdmin.accessToken}` },
    })).json();
    assert.ok(saNotifs.unreadCount >= 2);
    for (const n of saNotifs.notifications) {
      assert.equal(n.privacyVerified, true);
      assert.ok(!/hiv|hbv|hcv|syphilis|reactive|patient name/i.test(`${n.title} ${n.body}`));
    }

    const readAll = await (await fetch(`${baseUrl}/notifications/read-all`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${superAdmin.accessToken}` },
    })).json();
    assert.equal(readAll.unreadCount, 0);
    assert.ok(readAll.updatedCount >= 2);
  });

  it('keeps reactive TTI counseling notification strictly privacy-safe and readable via GET /notifications', async () => {
    const lab = await loginEmail('medical@bloodlink.et');
    await fetch(`${baseUrl}/inventory/units/50000000-0000-4000-8000-000000000006/tti`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${lab.accessToken}` },
      body: JSON.stringify({ hiv: 'REACTIVE', hbv: 'NEGATIVE', hcv: 'NEGATIVE', syphilis: 'NEGATIVE' }),
    });

    const chaltu = await loginEmail('chaltu@bloodlink.et');
    const notifs = await (await fetch(`${baseUrl}/notifications`, {
      headers: { Authorization: `Bearer ${chaltu.accessToken}` },
    })).json();
    assert.equal(notifs.unreadCount, 1);
    assert.equal(notifs.notifications[0].kind, 'PRIVATE_COUNSELING');
    assert.ok(!/hiv|reactive|positive/i.test(notifs.notifications[0].body));
  });
});
