import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webSrc = path.resolve(__dirname, '../src');

test('GoogleSignInButton uses official Google Identity Services and never exposes client secret', () => {
  const stripComments = (code) => code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  const btn = fs.readFileSync(path.join(webSrc, 'components/GoogleSignInButton.tsx'), 'utf8');
  assert.match(btn, /https:\/\/accounts\.google\.com\/gsi\/client/);
  assert.match(btn, /\/auth\/google\/config/);
  assert.match(btn, /VITE_GOOGLE_CLIENT_ID/);
  assert.equal(/CLIENT_SECRET|client_secret/i.test(stripComments(btn)), false);

  // Scan ALL web-admin/src code (excluding comments) to verify zero client secret references
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
        const content = stripComments(fs.readFileSync(full, 'utf8'));
        assert.equal(/GOOGLE_CLIENT_SECRET|client_secret/i.test(content), false, `Client secret leaked in ${full}`);
      }
    }
  };
  walk(webSrc);
});

test('LoginPage and RegisterPage include Continue with Google without allowing privileged role selection', () => {
  const authPages = fs.readFileSync(path.join(webSrc, 'pages/AuthPages.tsx'), 'utf8');
  const matches = authPages.match(/<GoogleSignInButton/g) || [];
  assert.equal(matches.length, 2, 'Expected GoogleSignInButton on both LoginPage and RegisterPage');
  assert.match(authPages, /loginWithGoogle\(idToken/);
  // Public role dropdown never offers SUPER_ADMIN or ADMIN
  const roleSelect = authPages.slice(authPages.indexOf('id="reg-role"'), authPages.indexOf('</select>'));
  assert.equal(/SUPER_ADMIN|SYSTEM_ADMIN|value="ADMIN"/.test(roleSelect), false);
});
