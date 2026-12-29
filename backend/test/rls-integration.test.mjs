import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { applySecurityContextTx } from '../dist/infrastructure/database.service.js';
import { PaymentService } from '../src/core/payments.mjs';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '../db/migrations');
const compatPreamble = path.resolve(__dirname, '../db/verify/pg17_compat_preamble.sql');

function findPgBin(name) {
  for (const dir of ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/bin']) {
    const candidate = path.join(dir, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

const initdbBin = findPgBin('initdb');
const pgCtlBin = findPgBin('pg_ctl');
const psqlBin = findPgBin('psql');
const hasLocalPg = Boolean(initdbBin && pgCtlBin && psqlBin);

const IDS = {
  facA: '11111111-1111-4111-8111-111111111111',
  facB: '11111111-1111-4111-8111-222222222222',
  admin: '22222222-2222-4222-8222-000000000001',
  superAdmin: '22222222-2222-4222-8222-000000000002',
  staffA: '22222222-2222-4222-8222-000000000003',
  staffB: '22222222-2222-4222-8222-000000000004',
  donorA: '22222222-2222-4222-8222-000000000005',
  donorB: '22222222-2222-4222-8222-000000000006',
  requesterA: '22222222-2222-4222-8222-000000000007',
  driveA: '33333333-3333-4333-8333-000000000001',
  reqA: '44444444-4444-4444-8444-000000000001',
  reqB: '44444444-4444-4444-8444-000000000002',
  unitA: '55555555-5555-4555-8555-000000000001',
  unitB: '55555555-5555-4555-8555-000000000002',
  payA: '66666666-6666-4666-8666-000000000001',
  payB: '66666666-6666-4666-8666-000000000002',
};

async function withCtx(pool, ctx, fn) {
  const client = await pool.connect();
  let destroy = false;
  try {
    await client.query('BEGIN');
    await applySecurityContextTx(client, ctx);
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      destroy = true;
    }
    throw err;
  } finally {
    client.release(destroy);
  }
}

test(
  'Real PostgreSQL 17 non-owner NOBYPASSRLS isolation, pool-leak safety & special flows',
  { skip: !hasLocalPg && 'Local PostgreSQL 17 binaries not installed' },
  async (t) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bloodlink-rls-test-'));
    const dataDir = path.join(tmpDir, 'data');
    const sockDir = path.join(tmpDir, 'sock');
    fs.mkdirSync(sockDir, { recursive: true });
    const port = String(55000 + Math.floor(Math.random() * 4000));
    const appPassword = crypto.randomBytes(16).toString('hex');
    const ownerUser = 'bloodlink_owner';
    const appUser = 'bloodlink_test_app';

    let appPool;
    let ownerPool;

    t.after(async () => {
      if (appPool) await appPool.end().catch(() => {});
      if (ownerPool) await ownerPool.end().catch(() => {});
      try {
        execFileSync(pgCtlBin, ['-D', dataDir, '-m', 'fast', 'stop'], { stdio: 'ignore' });
      } catch {
        // already stopped
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    execFileSync(initdbBin, ['-D', dataDir, '-U', ownerUser, '--auth=trust', '--encoding=UTF8', '--locale=C'], {
      stdio: 'pipe',
    });
    fs.appendFileSync(
      path.join(dataDir, 'postgresql.conf'),
      `\nlisten_addresses = '127.0.0.1'\nport = ${port}\nunix_socket_directories = '${sockDir}'\n`,
    );
    execFileSync(pgCtlBin, ['-D', dataDir, '-l', path.join(tmpDir, 'pg.log'), 'start'], {
      stdio: 'pipe',
    });

    const runSqlFile = (filePath) => {
      execFileSync(psqlBin, ['-h', '127.0.0.1', '-p', port, '-U', ownerUser, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-f', filePath], {
        stdio: 'pipe',
      });
    };

    // Load compatibility preamble + real migrations 001..008 (strip CREATE EXTENSION postgis line only for vanilla PG17).
    runSqlFile(compatPreamble);
    const orderedMigrations = [
      '001_init_schema.sql',
      '002_platform_expansion.sql',
      '003_hierarchical_rbac_payments_alerts.sql',
      '004_notifications_and_sync_persistence.sql',
      '005_payment_webhook_events.sql',
      '006_db_security_rls.sql',
      '007_admin_totp_mfa.sql',
      '008_rls_context_and_special_flows.sql',
    ];
    for (const file of orderedMigrations) {
      const fullPath = path.join(migrationsDir, file);
      if (file === '001_init_schema.sql') {
        const adapted = fs
          .readFileSync(fullPath, 'utf8')
          .replace(/^CREATE EXTENSION IF NOT EXISTS "postgis";/m, '-- postgis shimmed by pg17_compat_preamble.sql')
          .replace(/GEOGRAPHY\(Point,\s*4326\)/gi, 'geography');
        const tmpFile = path.join(tmpDir, '001_adapted.sql');
        fs.writeFileSync(tmpFile, adapted);
        runSqlFile(tmpFile);
      } else {
        runSqlFile(fullPath);
      }
    }

    ownerPool = new Pool({ host: '127.0.0.1', port: Number(port), user: ownerUser, database: 'postgres' });

    // Create strictly least-privilege LOGIN role inheriting bloodlink_app (non-owner, non-superuser, NOBYPASSRLS).
    await ownerPool.query(`CREATE ROLE ${appUser} LOGIN PASSWORD '${appPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT`);
    await ownerPool.query(`GRANT bloodlink_app TO ${appUser}`);

    // Seed isolated synthetic test rows as schema owner.
    await ownerPool.query(
      `INSERT INTO facilities (id, code, name, name_am, facility_type, area_type, region, city, location) VALUES
         ($1, 'FAC-A', 'Hospital A', 'ሆስፒታል ሀ', 'HOSPITAL', 'URBAN', 'Addis Ababa', 'Addis Ababa', ST_SetSRID(ST_MakePoint(38.75, 9.01), 4326)::geography),
         ($2, 'FAC-B', 'Hospital B', 'ሆስፒታል ለ', 'HOSPITAL', 'URBAN', 'Amhara', 'Bahir Dar', ST_SetSRID(ST_MakePoint(37.39, 11.59), 4326)::geography)`,
      [IDS.facA, IDS.facB],
    );
    await ownerPool.query(
      `INSERT INTO users (id, phone, role, facility_id, full_name) VALUES
         ($1, '+251911000011', 'ADMIN', NULL, 'National Admin'),
         ($2, '+251911000012', 'SUPER_ADMIN', NULL, 'Super Admin'),
         ($3, '+251911000013', 'HOSPITAL_STAFF', $7, 'Staff A'),
         ($4, '+251911000014', 'HOSPITAL_STAFF', $8, 'Staff B'),
         ($5, '+251911000015', 'DONOR', NULL, 'Donor A'),
         ($6, '+251911000016', 'DONOR', NULL, 'Donor B'),
         ($9, '+251911000017', 'REQUESTER', NULL, 'Requester A')`,
      [IDS.admin, IDS.superAdmin, IDS.staffA, IDS.staffB, IDS.donorA, IDS.donorB, IDS.facA, IDS.facB, IDS.requesterA],
    );
    await ownerPool.query(
      `INSERT INTO donor_profiles (user_id, donor_code, full_name, date_of_birth, sex, verified_blood_type, blood_type_verified, deferral_status, total_verified_donations, qr_public_token) VALUES
         ($1, 'BL-T-A', 'Donor A', '1995-01-01', 'M', 'O-', TRUE, 'ELIGIBLE', 4, 'QR-T-A'),
         ($2, 'BL-T-B', 'Donor B', '1996-01-01', 'F', 'A+', TRUE, 'ELIGIBLE', 2, 'QR-T-B')`,
      [IDS.donorA, IDS.donorB],
    );
    await ownerPool.query(
      `INSERT INTO mobile_drives (id, facility_id, title, title_am, venue, area_type, location, starts_at, ends_at, capacity, status) VALUES
         ($1, $2, 'Drive A', 'ዘመቻ ሀ', 'Campus', 'URBAN', ST_SetSRID(ST_MakePoint(38.76, 9.04), 4326)::geography, NOW() + INTERVAL '1 day', NOW() + INTERVAL '2 days', 50, 'PLANNED')`,
      [IDS.driveA, IDS.facA],
    );
    await ownerPool.query(
      `INSERT INTO blood_requests (id, request_code, hospital_facility_id, urgency, blood_type, component_type, units_requested, status, patient_ref_code, needed_by, created_by, requester_user_id) VALUES
         ($1, 'REQ-T-A', $3, 'CRITICAL', 'O-', 'RBC', 2, 'OPEN', 'PT-A-1', NOW() + INTERVAL '6 hours', $5, $5),
         ($2, 'REQ-T-B', $4, 'ROUTINE', 'A+', 'RBC', 1, 'OPEN', 'PT-B-1', NOW() + INTERVAL '24 hours', $6, NULL)`,
      [IDS.reqA, IDS.reqB, IDS.facA, IDS.facB, IDS.requesterA, IDS.staffB],
    );
    await ownerPool.query(
      `INSERT INTO blood_units (id, unit_code, donor_id, facility_id, blood_type, component_type, status, collected_at, expires_at, tti_overall_status) VALUES
         ($1, 'UNIT-T-A', $3, $5, 'O-', 'RBC', 'AVAILABLE', NOW() - INTERVAL '2 days', NOW() + INTERVAL '20 days', 'NEGATIVE'),
         ($2, 'UNIT-T-B', $4, $6, 'A+', 'RBC', 'AVAILABLE', NOW() - INTERVAL '2 days', NOW() + INTERVAL '20 days', 'NEGATIVE')`,
      [IDS.unitA, IDS.unitB, IDS.donorA, IDS.donorB, IDS.facA, IDS.facB],
    );
    await ownerPool.query(
      `INSERT INTO payments (id, tx_ref, idempotency_key, user_id, facility_id, provider, purpose, amount_etb, status) VALUES
         ($1, 'TX-T-A', 'IDEMP-T-A', $3, $5, 'TELEBIRR', 'CAMPAIGN_SUPPORT', 500, 'PENDING'),
         ($2, 'TX-T-B', 'IDEMP-T-B', $4, $6, 'CBE_BIRR', 'CAMPAIGN_SUPPORT', 250, 'PENDING')`,
      [IDS.payA, IDS.payB, IDS.donorA, IDS.donorB, IDS.facA, IDS.facB],
    );

    // Connect runtime pool strictly as non-owner, non-superuser, NOBYPASSRLS role with max: 1 to test pool reuse!
    appPool = new Pool({
      host: '127.0.0.1',
      port: Number(port),
      user: appUser,
      password: appPassword,
      database: 'postgres',
      max: 1,
    });

    // Confirm role lacks superuser and bypassrls!
    const roleCheck = await appPool.query(
      'SELECT current_user, rolsuper, rolbypassrls, rolcreaterole FROM pg_roles WHERE rolname = current_user',
    );
    assert.equal(roleCheck.rows[0].current_user, appUser);
    assert.equal(roleCheck.rows[0].rolsuper, false);
    assert.equal(roleCheck.rows[0].rolbypassrls, false);

    // 1. Empty context returns 0 rows on ALL 5 RLS-protected tables.
    for (const tbl of ['donor_profiles', 'blood_requests', 'blood_units', 'payments', 'app_notifications']) {
      const r = await appPool.query(`SELECT COUNT(*)::int AS cnt FROM ${tbl}`);
      assert.equal(r.rows[0].cnt, 0, `Expected 0 rows on ${tbl} with no security context`);
    }

    // 2. donor_profiles isolation
    const dA = await withCtx(appPool, { userId: IDS.donorA, role: 'DONOR' }, (c) =>
      c.query('SELECT user_id FROM donor_profiles'),
    );
    assert.deepEqual(dA.rows.map((r) => r.user_id), [IDS.donorA]);

    const dStaff = await withCtx(appPool, { userId: IDS.staffA, role: 'HOSPITAL_STAFF', facilityId: IDS.facA }, (c) =>
      c.query('SELECT user_id FROM donor_profiles'),
    );
    assert.equal(dStaff.rowCount, 0);

    // 3. blood_requests isolation
    const reqFacA = await withCtx(appPool, { userId: IDS.staffA, role: 'HOSPITAL_STAFF', facilityId: IDS.facA }, (c) =>
      c.query('SELECT id FROM blood_requests'),
    );
    assert.deepEqual(reqFacA.rows.map((r) => r.id), [IDS.reqA]);

    const reqOwn = await withCtx(appPool, { userId: IDS.requesterA, role: 'REQUESTER' }, (c) =>
      c.query('SELECT id FROM blood_requests'),
    );
    assert.deepEqual(reqOwn.rows.map((r) => r.id), [IDS.reqA]);

    const reqAdmin = await withCtx(appPool, { userId: IDS.admin, role: 'ADMIN' }, (c) =>
      c.query('SELECT id FROM blood_requests ORDER BY id'),
    );
    assert.deepEqual(reqAdmin.rows.map((r) => r.id), [IDS.reqA, IDS.reqB]);

    // 4. blood_units isolation
    const unitFacA = await withCtx(appPool, { userId: IDS.staffA, role: 'HOSPITAL_STAFF', facilityId: IDS.facA }, (c) =>
      c.query('SELECT id FROM blood_units'),
    );
    assert.deepEqual(unitFacA.rows.map((r) => r.id), [IDS.unitA]);

    const unitDonor = await withCtx(appPool, { userId: IDS.donorA, role: 'DONOR' }, (c) =>
      c.query('SELECT id FROM blood_units'),
    );
    assert.equal(unitDonor.rowCount, 0);

    // 5. payments isolation
    const payDonorA = await withCtx(appPool, { userId: IDS.donorA, role: 'DONOR' }, (c) =>
      c.query('SELECT id FROM payments'),
    );
    assert.deepEqual(payDonorA.rows.map((r) => r.id), [IDS.payA]);

    // 6. Special Flow #1: Public overview aggregate counts (zero PII, works with NO context)
    const ov = await appPool.query('SELECT * FROM get_public_overview_counts()');
    assert.equal(ov.rows[0].facilitiesCount, 2);
    assert.equal(ov.rows[0].activeCampaignsCount, 1);
    assert.equal(ov.rows[0].availableUnitsCount, 2);
    assert.equal(ov.rows[0].verifiedDonorsCount, 2);
    assert.equal(ov.rows[0].openRequestsCount, 2);
    assert.equal(ov.rows[0].totalVerifiedDonations, 6);

    const st = await appPool.query('SELECT blood_type, cnt FROM get_public_stock_by_type() ORDER BY blood_type');
    assert.deepEqual(st.rows, [
      { blood_type: 'O-', cnt: 1 },
      { blood_type: 'A+', cnt: 1 },
    ]);

    // 7. Special Flow #2: Unauthenticated contact notification to ADMIN
    const adminNotif = await appPool.query(
      "SELECT * FROM emit_system_notification(NULL, 'ADMIN', 'CONTACT_MESSAGE', 'New Inquiry', 'አዲስ መልእክት', 'Subject: Help', 'ርዕስ፡ እገዛ')",
    );
    assert.equal(adminNotif.rows[0].recipient_role, 'ADMIN');

    // Donor A cannot read ADMIN notifications; ADMIN can!
    const donorSeesAdmin = await withCtx(appPool, { userId: IDS.donorA, role: 'DONOR' }, (c) =>
      c.query('SELECT id FROM app_notifications'),
    );
    assert.equal(donorSeesAdmin.rowCount, 0);

    const adminSeesAdmin = await withCtx(appPool, { userId: IDS.admin, role: 'ADMIN' }, (c) =>
      c.query('SELECT id FROM app_notifications'),
    );
    assert.equal(adminSeesAdmin.rowCount, 1);

    // Direct cross-user INSERT into app_notifications as Donor A is REJECTED by RLS!
    await assert.rejects(
      () =>
        withCtx(appPool, { userId: IDS.donorA, role: 'DONOR' }, (c) =>
          c.query(
            `INSERT INTO app_notifications (recipient_user_id, kind, title, title_am, body, body_am)
             VALUES ($1, 'SPOOF', 'Bad', 'Bad', 'Bad', 'Bad')`,
            [IDS.donorB],
          ),
        ),
      /row-level security policy/i,
    );

    // 8. Special Flow #3: Cross-user server notification via SECURITY DEFINER + DB PDPP guard
    await withCtx(appPool, { userId: IDS.donorA, role: 'DONOR' }, (c) =>
      c.query(
        "SELECT * FROM emit_system_notification($1, NULL, 'INFO', 'Thank you', 'እናመሰግናለን', 'Your visit is confirmed.', 'ቀጠሮዎ ተረጋግጧል።')",
        [IDS.donorB],
      ),
    );
    const donorBNotifs = await withCtx(appPool, { userId: IDS.donorB, role: 'DONOR' }, (c) =>
      c.query('SELECT recipient_user_id FROM app_notifications'),
    );
    assert.deepEqual(donorBNotifs.rows.map((r) => r.recipient_user_id), [IDS.donorB]);

    await assert.rejects(
      () =>
        appPool.query(
          "SELECT * FROM emit_system_notification($1, NULL, 'PRIVATE_COUNSELING', 'Test result', 'ውጤት', 'Donor is HIV reactive', 'ውጤት')",
          [IDS.donorB],
        ),
      /PDPP Privacy Guard/i,
    );

    // 9. Special Flow #4: Unauthenticated HMAC webhook lookup, signature validation & atomic state machine
    const paymentSvc = new PaymentService('test-webhook-secret-minimum-32-chars-ok');
    const validHexSig = paymentSvc.signEvent({ txRef: 'TX-T-A', status: 'SUCCESS', amountEtb: 500 });
    assert.equal(paymentSvc.verifyEventSignature({ txRef: 'TX-T-A', status: 'SUCCESS', amountEtb: 500, signature: validHexSig }), true);
    assert.equal(paymentSvc.verifyEventSignature({ txRef: 'TX-T-A', status: 'SUCCESS', amountEtb: 500, signature: '' }), false);
    assert.equal(paymentSvc.verifyEventSignature({ txRef: 'TX-T-A', status: 'SUCCESS', amountEtb: 500, signature: '0'.repeat(64) }), false);
    assert.equal(paymentSvc.verifyEventSignature({ txRef: 'TX-T-A', status: 'FAILED', amountEtb: 500, signature: validHexSig }), false);
    assert.equal(paymentSvc.verifyEventSignature({ txRef: 'TX-T-A', status: 'SUCCESS', amountEtb: 501, signature: validHexSig }), false);

    // Malformed/empty signature rejected inside PostgreSQL
    await assert.rejects(
      () =>
        withCtx(appPool, {}, (c) =>
          c.query(
            "SELECT * FROM apply_webhook_payment_status($1, 'PENDING'::payment_status, 'SUCCESS'::payment_status, 'not-a-valid-hex-sig')",
            [IDS.payA],
          ),
        ),
      /Invalid payment webhook signature format/i,
    );

    // Valid 64-char hex signature transitions atomically PENDING -> SUCCESS
    await withCtx(appPool, {}, async (c) => {
      const pRes = await c.query('SELECT * FROM get_payment_for_webhook($1)', ['TX-T-A']);
      assert.equal(pRes.rowCount, 1);
      assert.equal(pRes.rows[0].status, 'PENDING');

      const upd = await c.query(
        "SELECT * FROM apply_webhook_payment_status($1, 'PENDING'::payment_status, 'SUCCESS'::payment_status, $2)",
        [IDS.payA, validHexSig],
      );
      assert.equal(upd.rows[0].status, 'SUCCESS');
    });

    // Duplicate / stale transition (expected PENDING when row is already SUCCESS) rejected!
    await assert.rejects(
      () =>
        withCtx(appPool, {}, (c) =>
          c.query(
            "SELECT * FROM apply_webhook_payment_status($1, 'PENDING'::payment_status, 'SUCCESS'::payment_status, $2)",
            [IDS.payA, validHexSig],
          ),
        ),
      /Payment status mismatch/i,
    );

    // Terminal-state regressions rejected inside PostgreSQL
    await assert.rejects(
      () =>
        withCtx(appPool, {}, (c) =>
          c.query(
            "SELECT * FROM apply_webhook_payment_status($1, 'SUCCESS'::payment_status, 'PENDING'::payment_status, $2)",
            [IDS.payA, validHexSig],
          ),
        ),
      /Invalid payment webhook transition/i,
    );
    await assert.rejects(
      () =>
        withCtx(appPool, {}, (c) =>
          c.query(
            "SELECT * FROM apply_webhook_payment_status($1, 'REFUNDED'::payment_status, 'SUCCESS'::payment_status, $2)",
            [IDS.payA, validHexSig],
          ),
        ),
      /Invalid payment webhook transition/i,
    );

    // 9b. SECURITY DEFINER catalog privileges, pinned search_path & unauthorized role denial
    const definerFuncs = [
      'get_public_overview_counts()',
      'get_public_stock_by_type()',
      'emit_system_notification(uuid,user_role,character varying,character varying,character varying,text,text)',
      'get_payment_for_webhook(character varying)',
      'apply_webhook_payment_status(uuid,payment_status,payment_status,character varying)',
    ];
    for (const sig of definerFuncs) {
      const cat = await ownerPool.query(
        `SELECT p.prosecdef, p.proconfig, pg_get_userbyid(p.proowner) AS owner,
                has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec,
                has_function_privilege($2, p.oid, 'EXECUTE') AS app_exec
         FROM pg_proc p
         WHERE p.oid = $1::regprocedure`,
        [sig, appUser],
      );
      assert.equal(cat.rowCount, 1, `Missing function ${sig}`);
      assert.equal(cat.rows[0].prosecdef, true, `${sig} must be SECURITY DEFINER`);
      assert.equal(cat.rows[0].owner, ownerUser, `${sig} must be owned by schema owner`);
      assert.ok((cat.rows[0].proconfig || []).includes('search_path=public, pg_temp'), `${sig} must pin search_path`);
      assert.equal(cat.rows[0].public_exec, false, `PUBLIC must NOT execute ${sig}`);
      assert.equal(cat.rows[0].app_exec, true, `${appUser} must execute ${sig}`);
    }

    const unprivUser = 'unrelated_unpriv';
    const unprivPass = crypto.randomBytes(16).toString('hex');
    await ownerPool.query(`CREATE ROLE ${unprivUser} LOGIN PASSWORD '${unprivPass}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    const unprivPool = new Pool({ host: '127.0.0.1', port: Number(port), user: unprivUser, password: unprivPass, database: 'postgres', max: 1 });
    try {
      for (const call of [
        'SELECT * FROM get_public_overview_counts()',
        'SELECT * FROM get_public_stock_by_type()',
        "SELECT * FROM get_payment_for_webhook('TX-T-A')",
      ]) {
        await assert.rejects(() => unprivPool.query(call), /permission denied for function/i);
      }
    } finally {
      await unprivPool.end();
    }

    // 9c. Hospital role exclusion check on DonorsController.listDonors + duplicate-signature check in OpsController
    const donorsSrc = fs.readFileSync(path.resolve(__dirname, '../src/modules/donors.controller.ts'), 'utf8');
    const listDonorsBlock = donorsSrc.slice(donorsSrc.indexOf('async listDonors'), donorsSrc.indexOf('async registerDonorProfile'));
    assert.equal(/HOSPITAL_ADMIN|HOSPITAL_STAFF/.test(listDonorsBlock), false);

    const opsSrc = fs.readFileSync(path.resolve(__dirname, '../src/modules/ops.controller.ts'), 'utf8');
    assert.match(opsSrc, /duplicate_signature/);

    // 10. Connection pool context leakage test (same backend PID reused across committed & rolled-back tx)
    const pidAdmin = await withCtx(appPool, { userId: IDS.superAdmin, role: 'SUPER_ADMIN', facilityId: IDS.facA }, async (c) => {
      const r = await c.query('SELECT pg_backend_pid() AS pid');
      return r.rows[0].pid;
    });

    await assert.rejects(() =>
      withCtx(appPool, { userId: IDS.admin, role: 'ADMIN', facilityId: IDS.facB }, async () => {
        throw new Error('Simulated transaction failure');
      }),
    );

    const leaked = await appPool.query(
      `SELECT
         pg_backend_pid() AS pid,
         COALESCE(current_setting('app.current_user_id', true), '') AS uid,
         COALESCE(current_setting('app.current_role', true), '') AS role,
         COALESCE(current_setting('app.current_facility_id', true), '') AS fid,
         (SELECT COUNT(*)::int FROM donor_profiles) AS donors`,
    );
    assert.equal(leaked.rows[0].pid, pidAdmin, 'Expected single-connection pool to reuse same backend PID');
    assert.equal(leaked.rows[0].uid, '');
    assert.equal(leaked.rows[0].role, '');
    assert.equal(leaked.rows[0].fid, '');
    assert.equal(leaked.rows[0].donors, 0);
  },
);
