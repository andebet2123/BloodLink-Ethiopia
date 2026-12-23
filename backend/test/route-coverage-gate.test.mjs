import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(__dirname, '..');

function extractDevServerRoutes() {
  const src = fs.readFileSync(resolve(backendRoot, 'scripts/dev-server.mjs'), 'utf8');
  const lines = src.split('\n');
  const routes = new Set();
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const m = l.match(/method === '([A-Z]+)' && path === '(\/api\/v1[^']+)'/);
    if (m) {
      routes.add(`${m[1]} ${m[2]}`);
      continue;
    }
    const rm = l.match(/const (\w+) = path\.match\(\/\^(.+)\$\/\);/);
    if (rm) {
      const next = `${lines[i + 1] || ''} ${lines[i + 2] || ''}`;
      const methods = [...new Set([...next.matchAll(/method === '([A-Z]+)'/g)].map((x) => x[1]))];
      const normalized = rm[2].replace(/\\\//g, '/').replace(/\(\[\^\/\]\+\)/g, ':p');
      for (const meth of methods) routes.add(`${meth} ${normalized}`);
    }
  }
  return routes;
}

function normalizePath(p) {
  return `/api/v1/${p.replace(/^\/+|\/+$/g, '')}`
    .replace(/\/+/g, '/')
    .replace(/:[A-Za-z0-9_]+/g, ':p')
    .replace(/\/$/, '');
}

function extractNestRoutesFromAppModule() {
  const appMod = fs.readFileSync(resolve(backendRoot, 'src/app.module.ts'), 'utf8');
  const imports = [...appMod.matchAll(/import \{[^}]+\} from '\.\/modules\/([^']+)\.js';/g)].map((m) => m[1]);
  const routes = new Set();
  for (const modFile of imports) {
    const src = fs.readFileSync(resolve(backendRoot, `src/modules/${modFile}.ts`), 'utf8');
    const ctrlMatch = src.match(/@Controller\((?:'([^']*)')?\)/);
    const prefix = ctrlMatch?.[1] || '';
    for (const m of src.matchAll(/@(Get|Post|Put|Patch|Delete)\((?:'([^']*)')?\)/g)) {
      const method = m[1].toUpperCase();
      const sub = m[2] || '';
      const full = normalizePath(`${prefix}/${sub}`);
      routes.add(`${method} ${full}`);
    }
  }
  return { routes, controllerFiles: imports };
}

test('NestJS AppModule covers 100% of dev-server.mjs API routes', () => {
  const devRoutes = extractDevServerRoutes();
  const { routes: nestRoutes } = extractNestRoutesFromAppModule();
  const missing = [...devRoutes].filter((r) => !nestRoutes.has(r));
  assert.deepEqual(missing, [], `Missing routes in NestJS AppModule:\n${missing.join('\n')}`);
  assert.ok(devRoutes.size >= 82, `Expected >= 82 dev routes, got ${devRoutes.size}`);
});

test('Active NestJS production controllers never import in-memory store.mjs or createSeedStore', () => {
  const { controllerFiles } = extractNestRoutesFromAppModule();
  for (const file of controllerFiles) {
    const src = fs.readFileSync(resolve(backendRoot, `src/modules/${file}.ts`), 'utf8');
    assert.equal(/createSeedStore|core\/store\.mjs/.test(src), false, `${file}.ts must not use in-memory seed store`);
    if (file === 'sync.controller') {
      assert.equal(/new Map\(/.test(src), false, 'sync.controller.ts must persist idempotency in PostgreSQL, not Map');
    }
  }
});

test('AuthController verifyOtp never trusts caller-supplied role or userId', () => {
  const src = fs.readFileSync(resolve(backendRoot, 'src/modules/auth.controller.ts'), 'utf8');
  const fnBlock = src.slice(src.indexOf('verifyOtp('), src.indexOf('@Post(\'auth/register\')'));
  assert.equal(/body\.role|body\.userId/.test(fnBlock), false, 'verifyOtp must never read body.role or body.userId');
});
