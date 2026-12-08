/**
 * TripSplit security hygiene check.
 *
 * Runs in CI (`npm run security:check`) and exits non-zero on any violation:
 *   1. Secret keys (SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY, OPENAI_API_KEY,
 *      RESEND_API_KEY, OPENROUTESERVICE_API_KEY) never appear in client bundles
 *      under .next/static/ or in NEXT_PUBLIC_* variables.
 *   2. next.config.ts emits CSP, HSTS, X-Frame-Options: DENY,
 *      X-Content-Type-Options: nosniff, Referrer-Policy, Permissions-Policy.
 *   3. `npm audit --audit-level=high` is clean.
 */

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = process.cwd();
const SECRETS = [
  'SUPABASE_SERVICE_ROLE_KEY',
  'GEMINI_API_KEY',
  'OPENAI_API_KEY',
  'RESEND_API_KEY',
  'OPENROUTESERVICE_API_KEY',
];
let failures = 0;

function fail(msg) {
  failures += 1;
  console.error(`[security:check] FAIL: ${msg}`);
}
function pass(msg) {
  console.log(`[security:check] ok: ${msg}`);
}

// --- 1. Secrets must not leak into client bundles or NEXT_PUBLIC_* variables ---

function scanText(label, text) {
  let found = false;
  for (const secret of SECRETS) {
    if (text.includes(secret)) {
      fail(`${label}: leaked secret reference "${secret}"`);
      found = true;
    }
  }
  return !found;
}

// NEXT_PUBLIC_* variables from env files must not be secret keys.
for (const envFile of ['.env.example', '.env.local']) {
  const p = join(ROOT, envFile);
  if (!existsSync(p)) continue;
  const text = readFileSync(p, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.startsWith('NEXT_PUBLIC_')) continue;
    const eq = trimmed.indexOf('=');
    const name = trimmed.slice(0, eq);
    const value = trimmed.slice(eq + 1).trim();
    for (const secret of SECRETS) {
      if (value.includes(secret) || name.toUpperCase().includes(secret)) {
        fail(`${envFile}: NEXT_PUBLIC_* variable "${name}" references secret "${secret}"`);
      }
    }
  }
}
pass('NEXT_PUBLIC_* env variables reference no server secrets');

// Client bundles (only after a production build).
const staticDir = join(ROOT, '.next', 'static');
if (existsSync(staticDir)) {
  let scanned = 0;
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && /\.(js|mjs|css|json|html)$/.test(entry.name)) {
        scanned += 1;
        scanText(full, readFileSync(full, 'utf8'));
      }
    }
  }
  walk(staticDir);
  pass(`scanned ${scanned} client bundle files under .next/static for secrets`);
} else {
  console.log('[security:check] skip: .next/static not present (run `npm run build` first)');
}

// --- 2. Security headers in next.config.ts ---

const nextConfig = readFileSync(join(ROOT, 'next.config.ts'), 'utf8');
const REQUIRED_HEADERS = [
  'Content-Security-Policy',
  'Strict-Transport-Security',
  'X-Frame-Options',
  'X-Content-Type-Options',
  'Referrer-Policy',
  'Permissions-Policy',
];
for (const h of REQUIRED_HEADERS) {
  if (nextConfig.includes(`'${h}'`) || nextConfig.includes(`"${h}"`)) {
    pass(`next.config.ts sets ${h}`);
  } else {
    fail(`next.config.ts does not set ${h}`);
  }
}
if (!nextConfig.includes('DENY')) {
  fail('next.config.ts X-Frame-Options is not DENY');
} else {
  pass('next.config.ts X-Frame-Options is DENY');
}

// --- 3. Dependency audit ---

try {
  execSync('npm audit --audit-level=high', {
    stdio: 'pipe',
    timeout: 120000,
  });
  pass('npm audit --audit-level=high is clean');
} catch (err) {
  fail(`npm audit --audit-level=high reported issues: ${err.message}`);
}

console.log(`\n[security:check] ${failures === 0 ? 'ALL CHECKS PASSED' : failures + ' FAILURE(S)'}\n`);
process.exit(failures === 0 ? 0 : 1);
