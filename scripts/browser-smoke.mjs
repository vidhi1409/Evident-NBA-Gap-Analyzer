// Browser-based smoke test with Playwright + installed Microsoft Edge (channel msedge).
// Usage: EVIDENT_WEB_URL=http://127.0.0.1:5199 node scripts/_e2e_browser.mjs
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.EVIDENT_WEB_URL || 'http://127.0.0.1:5199';
const OUT = process.env.EVIDENT_E2E_OUT || 'backend/data/_browser';
mkdirSync(OUT, { recursive: true });

const results = { routes: [], errors: [], consoleErrors: [], checks: [] };
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.on('pageerror', (e) => results.errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') results.consoleErrors.push(m.text().slice(0, 300)); });
page.on('response', (r) => { if (r.status() >= 500) results.errors.push(`HTTP ${r.status()} ${r.url()}`); });

async function login(email, password) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 });
  await page.waitForLoadState('load'); await page.waitForTimeout(500);
}

const COORD = 'ananya.rao@demo-polytechnic.edu.in';
const ADMIN = 'meera.iyer@demo-polytechnic.edu.in';

// 1. Sign in as coordinator.
await login(COORD, 'evident2026');
await page.screenshot({ path: `${OUT}/01_dashboard_en.png`, fullPage: false });
results.checks.push({ name: 'coordinator login', ok: true });

// 2. Visit every route available to the coordinator, checking for page errors.
const routes = ['/', '/departments', '/evidence', '/upload', '/queue', '/classification', '/conflicts', '/criteria', '/gaps',
  '/recommendations', '/attainment', '/scoring', '/simulator', '/tasks', '/reminders', '/notifications', '/progress',
  '/progress/milestones', '/reports', '/sar', '/mock-visit', '/audit', '/settings', '/help'];
for (const route of routes) {
  const before = results.errors.length + results.consoleErrors.length;
  await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(350);
  const heading = (await page.locator('h1, h2').first().textContent().catch(() => '')) || '';
  const bodyLen = (await page.locator('body').innerText()).length;
  results.routes.push({ route, heading: heading.trim().slice(0, 80), bodyLen, newErrors: results.errors.length + results.consoleErrors.length - before });
}

// 3. Language switching via the UI language selector: English -> Hindi -> Marathi -> English.
async function switchLanguage(code) {
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const sel = page.locator('select:has(option[value="mr"])').first();
  await sel.selectOption(code);
  await page.waitForTimeout(900);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
}
const devaDigits = /[०१२३४५६७८९]/;
for (const code of ['hi', 'mr']) {
  try {
    await switchLanguage(code);
    const text = await page.locator('body').innerText();
    const stored = await page.evaluate(() => localStorage.getItem('evident-language'));
    results.checks.push({ name: `language ${code}`, stored, hasDevanagariDigits: devaDigits.test(text), devanagariChars: (text.match(/[\u0900-\u097F]/g) || []).length });
    await page.screenshot({ path: `${OUT}/02_dashboard_${code}.png`, fullPage: false });
  } catch (e) {
    results.checks.push({ name: `language ${code}`, error: String(e).slice(0, 200) });
  }
}
await switchLanguage('en');
results.checks.push({ name: 'language back to en', stored: await page.evaluate(() => localStorage.getItem('evident-language')) });

// 4. Change-password dialog opens and validates.
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
await page.locator('button[aria-label="Open profile menu"]').click();
await page.getByRole('menuitem', { name: 'Change password' }).click();
await page.waitForSelector('#pw-current');
results.checks.push({ name: 'change password dialog', ok: await page.locator('#pw-current').isVisible() });
await page.keyboard.press('Escape');

// 5. Sign out, then check the forgot-password and recovery panels on the login page.
await page.locator('button[aria-label="Open profile menu"]').click();
await page.getByRole('menuitem', { name: 'Sign out' }).click();
await page.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 });
await page.getByRole('button', { name: 'Forgot password?' }).click();
results.checks.push({ name: 'forgot password panel', ok: await page.getByRole('button', { name: 'Send recovery instructions' }).isVisible() });
await page.getByRole('button', { name: 'Back to sign in' }).click();
await page.getByRole('button', { name: 'Use a recovery code' }).click();
results.checks.push({ name: 'recovery code panel', ok: await page.locator('#recover-code').isVisible() });

// 6. Admin issues a one-time recovery code in User management, and the user resets the password in the browser.
await login(ADMIN, 'evident2026');
await page.goto(`${BASE}/admin/users`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(500);
const row = page.locator('tr', { hasText: 'priya.sharma@demo-polytechnic.edu.in' }).first();
await row.getByRole('button', { name: 'Issue recovery code' }).click();
await page.waitForSelector('text=One-time recovery code', { timeout: 15000 });
const code = await page.locator('.select-all').first().innerText();
results.checks.push({ name: 'admin recovery code issued', codeLength: code.trim().length });
await page.getByRole('button', { name: 'Close', exact: true }).last().click();

await page.locator('button[aria-label="Open profile menu"]').click();
await page.getByRole('menuitem', { name: 'Sign out' }).click();
await page.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 });
await page.getByRole('button', { name: 'Use a recovery code' }).click();
await page.fill('#recover-email', 'priya.sharma@demo-polytechnic.edu.in');
await page.fill('#recover-code', code.trim());
await page.fill('#recover-pw', 'BrowserReset789!');
await page.getByRole('button', { name: 'Reset password' }).click();
await page.waitForTimeout(1200);
results.checks.push({ name: 'reset password via browser', notice: await page.locator('[role="status"]').first().innerText().catch(() => '') });
await login('priya.sharma@demo-polytechnic.edu.in', 'BrowserReset789!');
results.checks.push({ name: 'login with reset password', url: page.url() });

// 7. Responsive screenshots at required widths.
for (const width of [1440, 1280, 1024, 768, 390, 360]) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  results.checks.push({ name: `viewport ${width}`, horizontalOverflowPx: overflow });
  await page.screenshot({ path: `${OUT}/03_dashboard_${width}.png`, fullPage: false });
}

console.log(JSON.stringify(results, null, 2));
await browser.close();
