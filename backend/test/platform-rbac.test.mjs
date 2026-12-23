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

describe('BloodLink Ethiopia Platform RBAC, Auth & Public APIs', () => {
  before(async () => {
    const app = createBloodLinkApp();
    server = app.server;
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('serves real public overview stats, compatibility matrix, and campaigns without auth', async () => {
    const ov = await fetch(`${baseUrl}/public/overview`);
    assert.equal(ov.status, 200);
    const ovData = await ov.json();
    assert.equal(ovData.stats.facilitiesCount, 3);
    assert.ok(ovData.stats.availableUnitsCount >= 3);
    assert.equal(ovData.campaigns.length, 2);

    const compat = await (await fetch(`${baseUrl}/public/compatibility`)).json();
    assert.equal(compat.matrix.length, 8);
  });

  it('validates and persists real Contact Us form submissions visible to Admin', async () => {
    const bad = await fetch(`${baseUrl}/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'A', email: 'not-an-email', subject: 'Hi', message: 'short' }),
    });
    assert.equal(bad.status, 400);

    const ok = await fetch(`${baseUrl}/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Tigist Alemu',
        email: 'tigist@example.et',
        subject: 'Mobile Drive Partnership',
        message: 'We want to host a voluntary blood donation drive at our university campus.',
      }),
    });
    assert.equal(ok.status, 201);

    const admin = await loginEmail('admin@bloodlink.et');
    assert.equal(admin.status, 200);
    const inbox = await (await fetch(`${baseUrl}/admin/contact-messages`, {
      headers: { Authorization: `Bearer ${admin.data.accessToken}` },
    })).json();
    assert.ok(inbox.messages.some((m) => m.email === 'tigist@example.et'));
  });

  it('blocks privilege escalation during public registration and profile update', async () => {
    for (const forbiddenRole of ['SUPER_ADMIN', 'ADMIN', 'BLOOD_BANK_ADMIN', 'HOSPITAL_ADMIN']) {
      const res = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Bad Actor',
          email: `${forbiddenRole.toLowerCase()}@evil.test`,
          phone: '+251911998877',
          password: 'Password#123',
          role: forbiddenRole,
        }),
      });
      assert.equal(res.status, 403);
    }

    const reg = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'New Volunteer',
        email: 'newvol@example.et',
        phone: '+251911776655',
        password: 'Password#123',
        role: 'VOLUNTEER',
      }),
    });
    assert.equal(reg.status, 201);
    const regData = await reg.json();
    assert.equal(regData.user.role, 'VOLUNTEER');

    // Attempt self-escalation via PATCH /profile
    const patch = await fetch(`${baseUrl}/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regData.accessToken}`,
      },
      body: JSON.stringify({ fullName: 'Updated Volunteer', role: 'SUPER_ADMIN', isActive: true }),
    });
    assert.equal(patch.status, 200);
    const patchData = await patch.json();
    assert.equal(patchData.user.fullName, 'Updated Volunteer');
    assert.equal(patchData.user.role, 'VOLUNTEER');
  });

  it('prevents Admin from modifying Super Admin while allowing Super Admin full control', async () => {
    const admin = await loginEmail('admin@bloodlink.et');
    const deny = await fetch(`${baseUrl}/admin/users/20000000-0000-4000-8000-000000000001/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.data.accessToken}` },
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(deny.status, 403);

    const denySettings = await fetch(`${baseUrl}/admin/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.data.accessToken}` },
      body: JSON.stringify({ emergencyHotline: '000' }),
    });
    assert.equal(denySettings.status, 403);

    const superAdmin = await loginEmail('superadmin@bloodlink.et');
    assert.equal(superAdmin.status, 200);
    const okSettings = await fetch(`${baseUrl}/admin/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdmin.data.accessToken}` },
      body: JSON.stringify({ supportHours: '24/7 Nationwide Dispatch' }),
    });
    assert.equal(okSettings.status, 200);
  });

  it('supports forgot/reset password flow and rejects wrong password', async () => {
    const bad = await loginEmail('volunteer@bloodlink.et', 'WrongPass#99');
    assert.equal(bad.status, 401);

    const forgot = await (await fetch(`${baseUrl}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'volunteer@bloodlink.et' }),
    })).json();
    assert.ok(forgot.devResetToken);

    const reset = await fetch(`${baseUrl}/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: forgot.devResetToken, newPassword: 'NewStrongPassword#2026' }),
    });
    assert.equal(reset.status, 200);

    const loginNew = await loginEmail('volunteer@bloodlink.et', 'NewStrongPassword#2026');
    assert.equal(loginNew.status, 200);
  });

  it('supports volunteer campaign registration and requester privacy-scoped requests', async () => {
    const vol = await loginEmail('volunteer@bloodlink.et', 'NewStrongPassword#2026');
    const regRes = await fetch(`${baseUrl}/campaigns/30000000-0000-4000-8000-000000000001/volunteer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vol.data.accessToken}` },
      body: JSON.stringify({ roleNote: 'Check-in Desk' }),
    });
    assert.equal(regRes.status, 201);

    const reqUser = await loginEmail('requester@bloodlink.et');
    const created = await fetch(`${baseUrl}/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reqUser.data.accessToken}` },
      body: JSON.stringify({ urgency: 'URGENT', bloodType: 'A+', componentType: 'RBC', unitsRequested: 1, patientRefCode: 'PT-REQ-001' }),
    });
    assert.equal(created.status, 201);

    const mine = await (await fetch(`${baseUrl}/requests`, {
      headers: { Authorization: `Bearer ${reqUser.data.accessToken}` },
    })).json();
    assert.equal(mine.requests.length, 1);
    assert.equal(mine.requests[0].patientRefCode, 'PT-REQ-001');
  });
});
