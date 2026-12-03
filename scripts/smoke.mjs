#!/usr/bin/env node
/**
 * Smoke test against a running Fitness Freaks Portal server (default http://localhost:3000).
 * Usage: PORTAL_URL=http://localhost:3000 PORTAL_USER=haroon PORTAL_PASS=... node scripts/smoke.mjs
 */

const baseUrl = process.env.PORTAL_URL || 'http://localhost:3000';
const username = process.env.PORTAL_USER || 'haroon';
const password = process.env.PORTAL_PASS;

async function main() {
  // 1. Health check
  const healthRes = await fetch(`${baseUrl}/api/health`);
  const health = await healthRes.json();
  if (!health.ok) {
    throw new Error(`Health check failed: ${JSON.stringify(health)}`);
  }
  console.log('[ok] GET /api/health', health.data);

  // 2. Auth gate check (must reject unauthenticated /api/today)
  const unauthRes = await fetch(`${baseUrl}/api/today`);
  if (unauthRes.status !== 401) {
    throw new Error(`Expected 401 for unauthenticated /api/today, got ${unauthRes.status}`);
  }
  console.log('[ok] Unauthenticated /api/today rejected with 401');

  // 3. Biometric layer must return 404 when disabled
  const deviceRes = await fetch(`${baseUrl}/api/device/sync`);
  if (deviceRes.status !== 404) {
    throw new Error(`Expected 404 for disabled /api/device/sync, got ${deviceRes.status}`);
  }
  console.log('[ok] Biometric device sync returns 404 when disabled');

  if (!password) {
    console.log('[skip] Authenticated smoke steps skipped (set PORTAL_PASS to test login + Today + Members)');
    return;
  }

  // 4. Sign in
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-FF-Client': 'portal' },
    body: JSON.stringify({ username, password }),
  });
  const loginJson = await loginRes.json();
  if (!loginJson.ok) throw new Error(`Login failed: ${JSON.stringify(loginJson)}`);

  const cookie = loginRes.headers.get('set-cookie')?.split(';')[0] ?? '';
  if (!cookie) throw new Error('No session cookie returned on login.');
  console.log('[ok] Signed in as', loginJson.data.user.full_name);

  // 5. Fetch Today dashboard
  const todayRes = await fetch(`${baseUrl}/api/today`, { headers: { Cookie: cookie } });
  const todayJson = await todayRes.json();
  if (!todayJson.ok) throw new Error(`Today failed: ${JSON.stringify(todayJson)}`);
  console.log('[ok] GET /api/today -> overdueCount:', todayJson.data.overdueCount, 'totalOwed:', todayJson.data.totalOwed);

  // 6. Fetch Members list
  const membersRes = await fetch(`${baseUrl}/api/members`, { headers: { Cookie: cookie } });
  const membersJson = await membersRes.json();
  if (!membersJson.ok) throw new Error(`Members failed: ${JSON.stringify(membersJson)}`);
  console.log('[ok] GET /api/members -> count:', membersJson.data.members.length);
}

main().catch((err) => {
  console.error('[fail]', err);
  process.exit(1);
});
