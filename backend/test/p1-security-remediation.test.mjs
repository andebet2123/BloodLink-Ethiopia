import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '../..');

test('SEC-06: Migration 006 enforces append-only audit_logs, pinned search_path, RLS, and least-privilege role', () => {
  const sql = fs.readFileSync(resolve(root, 'backend/db/migrations/006_db_security_rls.sql'), 'utf8');
  assert.match(sql, /trg_audit_logs_immutable/);
  assert.match(sql, /SET search_path = public, pg_temp/);
  for (const tbl of ['donor_profiles', 'blood_requests', 'blood_units', 'payments', 'app_notifications']) {
    assert.match(sql, new RegExp(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY`));
  }
  assert.match(sql, /REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM bloodlink_app/);
});

test('SEC-07: Web Admin stores no JWT in localStorage and SSE uses single-use ticket (no ?token= JWT)', () => {
  const clientTs = fs.readFileSync(resolve(root, 'web-admin/src/api/client.ts'), 'utf8');
  assert.equal(/localStorage\.setItem/.test(clientTs), false);
  assert.match(clientTs, /credentials:\s*'include'/);

  const sseHook = fs.readFileSync(resolve(root, 'web-admin/src/hooks/useLiveEvents.ts'), 'utf8');
  assert.equal(/\?token=/.test(sseHook), false);
  assert.match(sseHook, /\/events\/ticket/);
  assert.match(sseHook, /\?ticket=/);

  const ops = fs.readFileSync(resolve(root, 'backend/src/modules/ops.controller.ts'), 'utf8');
  assert.match(ops, /@Post\('events\/ticket'\)/);
  assert.match(ops, /consumeTicket\(ticket\)/);

  const auth = fs.readFileSync(resolve(root, 'backend/src/modules/auth.controller.ts'), 'utf8');
  assert.match(auth, /HttpOnly/);
  assert.match(auth, /COOKIE_SAMESITE \|\| 'Strict'/);
  assert.match(auth, /SameSite=\$\{sameSite\}/);
  assert.match(auth, /sameSite === 'None'/);
  assert.match(auth, /bl_refresh/);
});

test('SEC-08: Dockerfiles use non-root USER, npm ci, .dockerignore, cap_drop ALL, and resource limits', () => {
  const beDf = fs.readFileSync(resolve(root, 'backend/Dockerfile'), 'utf8');
  const waDf = fs.readFileSync(resolve(root, 'web-admin/Dockerfile'), 'utf8');
  assert.match(beDf, /RUN npm ci/);
  assert.match(beDf, /^USER node$/m);
  assert.match(waDf, /RUN npm ci/);
  assert.match(waDf, /nginx-unprivileged/);
  assert.match(waDf, /^USER 101$/m);
  assert.equal(fs.existsSync(resolve(root, 'backend/.dockerignore')), true);
  assert.equal(fs.existsSync(resolve(root, 'web-admin/.dockerignore')), true);

  const prodCompose = fs.readFileSync(resolve(root, 'infra/docker-compose.prod.yml'), 'utf8');
  assert.match(prodCompose, /no-new-privileges:true/);
  assert.match(prodCompose, /cap_drop:\s*\n\s*- ALL/);
  assert.match(prodCompose, /memory:/);
  assert.match(prodCompose, /cpus:/);
  assert.match(prodCompose, /006_db_security_rls\.sql/);
});

test('SEC-09: Android manifest disables backup/cleartext, release avoids debug signing, API client defaults to HTTPS', () => {
  const manifest = fs.readFileSync(resolve(root, 'mobile/android/app/src/main/AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);

  const gradle = fs.readFileSync(resolve(root, 'mobile/android/app/build.gradle.kts'), 'utf8');
  assert.equal(/signingConfig\s*=\s*signingConfigs\.getByName\("debug"\)/.test(gradle), false);
  assert.match(gradle, /KEYSTORE_PATH/);

  const apiClient = fs.readFileSync(resolve(root, 'mobile/lib/core/api_client.dart'), 'utf8');
  assert.match(apiClient, /defaultValue:\s*'https:\/\/bloodlink-ethiopia-api\.onrender\.com\/api\/v1'/);
  assert.equal(/defaultValue:\s*'http:\/\//.test(apiClient), false);
  assert.match(apiClient, /FlutterSecureStorage/);
});
