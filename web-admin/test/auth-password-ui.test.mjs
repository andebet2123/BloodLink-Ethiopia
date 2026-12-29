import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, '..');
const webSrc = path.resolve(__dirname, '../src');

function loadPasswordInputWithMockReact() {
  const esbuild = path.join(webRoot, 'node_modules/.bin/esbuild');
  const src = fs.readFileSync(path.join(webSrc, 'components/PasswordInput.tsx'), 'utf8');
  const compiled = execFileSync(
    esbuild,
    ['--loader=tsx', '--format=cjs', '--jsx=transform', '--target=es2020'],
    { input: src, encoding: 'utf8' },
  );

  const states = [];
  let cursor = 0;
  const mockReact = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (initial) => {
      const idx = cursor++;
      if (!(idx in states)) states[idx] = initial;
      const setState = (val) => {
        states[idx] = typeof val === 'function' ? val(states[idx]) : val;
      };
      return [states[idx], setState];
    },
  };
  const exportsObj = {};
  const sandbox = {
    exports: exportsObj,
    module: { exports: exportsObj },
    require: (id) => {
      if (id === 'react') return mockReact;
      throw new Error(`Unexpected import: ${id}`);
    },
  };
  vm.runInNewContext(compiled, sandbox, { filename: 'PasswordInput.cjs' });
  return {
    PasswordInput: sandbox.module.exports.PasswordInput,
    render: (props) => {
      cursor = 0;
      return sandbox.module.exports.PasswordInput(props);
    },
  };
}

test('PasswordInput defaults hidden and exposes accessible Show/Hide password labels', () => {
  const src = fs.readFileSync(path.join(webSrc, 'components/PasswordInput.tsx'), 'utf8');
  assert.match(src, /useState\(false\)/);
  assert.match(src, /type=\{visible \? 'text' : 'password'\}/);
  assert.match(src, /type="button"/);
  assert.match(src, /aria-label=\{label\}/);
  assert.match(src, /title=\{label\}/);
  assert.match(src, /aria-pressed=\{visible\}/);
  assert.match(src, /Show password/);
  assert.match(src, /Hide password/);
});

test('PasswordInput toggles input type between password and text on click (EN & AM)', () => {
  const { render } = loadPasswordInputWithMockReact();

  // Initial render (EN): hidden by default
  let tree = render({ id: 'reg-pw', locale: 'en', value: 'Secret123!' });
  let [inputEl, btnEl] = tree.children;
  assert.equal(inputEl.props.type, 'password');
  assert.equal(btnEl.props.type, 'button');
  assert.equal(btnEl.props['aria-pressed'], false);
  assert.equal(btnEl.props['aria-label'], 'Show password');
  assert.equal(btnEl.props.title, 'Show password');

  // Click 1: reveals password
  btnEl.props.onClick();
  tree = render({ id: 'reg-pw', locale: 'en', value: 'Secret123!' });
  [inputEl, btnEl] = tree.children;
  assert.equal(inputEl.props.type, 'text');
  assert.equal(btnEl.props['aria-pressed'], true);
  assert.equal(btnEl.props['aria-label'], 'Hide password');

  // Click 2: hides password again
  btnEl.props.onClick();
  tree = render({ id: 'reg-pw', locale: 'en', value: 'Secret123!' });
  [inputEl, btnEl] = tree.children;
  assert.equal(inputEl.props.type, 'password');
  assert.equal(btnEl.props['aria-pressed'], false);
  assert.equal(btnEl.props['aria-label'], 'Show password');

  // Amharic locale labels
  const am = loadPasswordInputWithMockReact();
  let amTree = am.render({ id: 'reg-pw', locale: 'am', value: 'Secret123!' });
  assert.equal(amTree.children[1].props['aria-label'], 'Show password / የይለፍ ቃል አሳይ');
  amTree.children[1].props.onClick();
  amTree = am.render({ id: 'reg-pw', locale: 'am', value: 'Secret123!' });
  assert.equal(amTree.children[1].props['aria-label'], 'Hide password / የይለፍ ቃል ደብቅ');
});

test('AuthPages uses PasswordInput on Login, Register (+ Confirm), and Reset Password without sending confirmPassword', () => {
  const src = fs.readFileSync(path.join(webSrc, 'pages/AuthPages.tsx'), 'utf8');

  // Login uses PasswordInput
  assert.match(src, /<PasswordInput id="login-pw"/);

  // Register uses independent PasswordInput for both Password and Confirm Password
  assert.match(src, /<PasswordInput id="reg-pw"/);
  assert.match(src, /<PasswordInput id="reg-pw-confirm"/);
  assert.match(src, /if \(form\.password !== confirmPassword\)/);
  assert.match(src, /Passwords do not match\./);
  assert.match(src, /var\(--color-danger\)/);
  assert.equal(src.includes('var(--danger)'), false);

  // Confirm password is kept out of the registerAccount API payload
  assert.match(src, /registerAccount\(\{ \.\.\.form, phoneVerificationToken: verificationToken \}\)/);
  const formInit = src.slice(src.indexOf('const [form, setForm]'), src.indexOf('const [confirmPassword'));
  assert.equal(/confirmPassword/.test(formInit), false);

  // Reset Password uses PasswordInput
  assert.match(src, /<PasswordInput id="rp-pw"/);

  // No raw <input type="password"> left in AuthPages
  assert.equal(/type="password"/.test(src), false);
});

test('PasswordInput styles use valid design tokens, stacking order, and mobile tap size', () => {
  const css = fs.readFileSync(path.join(webSrc, 'styles/global.css'), 'utf8');
  assert.match(css, /\.password-input-wrap/);
  assert.match(css, /\.password-toggle-btn:focus-visible/);
  assert.match(css, /z-index:\s*1;/);
  assert.match(css, /var\(--bg-subtle\)/);
  assert.match(css, /var\(--color-primary\)/);
  assert.equal(css.includes('var(--primary)'), false);
  assert.equal(css.includes('var(--surface-subtle'), false);
});

test('CSV exports use API_BASE_URL with credentials and NotificationBell handles omitted unreadCount', () => {
  const ent = fs.readFileSync(path.join(webSrc, 'pages/EnterpriseModules.tsx'), 'utf8');
  const ext = fs.readFileSync(path.join(webSrc, 'pages/DashboardExtraModules.tsx'), 'utf8');
  const bell = fs.readFileSync(path.join(webSrc, 'components/NotificationBell.tsx'), 'utf8');

  assert.equal(ent.includes("fetch('/api/v1/"), false);
  assert.equal(ext.includes('fetch(`/api/v1/'), false);
  assert.match(ent, /fetch\(`\$\{API_BASE_URL\}\/reports\/export/);
  assert.match(ext, /fetch\(`\$\{API_BASE_URL\}\/reports\/export/);
  assert.match(ent, /credentials:\s*'include'/);
  assert.match(ext, /credentials:\s*'include'/);
  assert.match(bell, /typeof res\?\.unreadCount === 'number'/);
});
