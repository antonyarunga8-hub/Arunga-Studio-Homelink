// Captures the real web app as JPEG files. Run by .github/workflows/screenshots.yml.
// Needs: npm run lab, npm run dev:web, a built Linux agent, and playwright-core with Chrome.
// Usage: node scripts/screenshots/web.mjs <homelink-agent> <agent state dir> <output dir>
// The account and household are named as tests. Measurements come from the real agent
// on the Linux computer this runs on: nothing is invented, and lab refuses simulated gateways.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [agent, state, out] = process.argv.slice(2);
const WEB = 'http://localhost:5173';
const MINUTES = Number(process.env.MEASURE_MINUTES ?? 10);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'dark',
  locale: 'en-GB', timezoneId: 'Africa/Nairobi', reducedMotion: 'reduce',
});
const page = await context.newPage();
page.setDefaultTimeout(30_000);

const shot = async (name, target = page) => {
  await target.waitForLoadState('networkidle').catch(() => {});
  await target.evaluate(() => document.fonts.ready);
  await target.waitForTimeout(600);
  await target.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 88 });
  console.log('captured', name);
};
const click = (name, role = 'button') => page.getByRole(role, { name, exact: true }).first().click();
const nav = async (name, heading) => {
  await page.getByRole('navigation', { name: 'Household' }).getByRole('link', { name }).click();
  await page.getByRole('heading', { name: heading, level: 1 }).waitFor();
};

const email = 'screenshots@example.test';
const password = randomBytes(18).toString('base64url');
await page.goto(WEB + '/login');
await page.getByRole('heading', { name: 'Sign in' }).waitFor();
await shot('web-authentication');
await page.goto(WEB + '/forgot-password');
await shot('web-password-reset');
await page.goto(WEB + '/register');
await shot('web-registration');
await page.getByLabel('Your name').fill('Test account');
await page.getByLabel('Email').fill(email);
await page.getByLabel('Password').fill(password);
await click('Create account');

await page.getByRole('heading', { name: 'Name your household' }).waitFor();
await shot('web-onboarding');
await page.getByLabel('Household name').fill('Test household');
await click('Continue to gateway pairing');
await page.getByRole('heading', { name: 'Pair a gateway' }).waitFor();
await shot('web-gateway-pairing');

// Screens of a household that has no gateway yet
await nav('Overview', 'Network overview');
await shot('web-household-dashboard-empty');
await nav('Devices', /./);
await shot('web-device-management-empty');

// Pair the real agent with the code shown on screen. The code itself is never captured.
await nav('Gateways', 'Gateways');
await click('Pair a gateway');
await page.getByLabel('Gateway name').fill('Linux test computer');
await page.getByLabel('Where will the agent run?').selectOption('linux');
await click('Generate one-time code');
const command = await page.locator('code', { hasText: 'homelink-agent enroll' }).innerText();
const code = command.match(/--code (\S+)/)[1];
const run = (args) => spawnSync(agent, args, { encoding: 'utf8' });
const enrolled = run(['enroll', '--api', 'http://localhost:4000', '--code', code, '--adapter', 'linux', '--state', state]);
if (enrolled.status !== 0) throw new Error('enrolment failed: ' + enrolled.stderr);
const running = spawn(agent, ['run', '--state', state], { stdio: 'ignore' });
await click('Done');

try {
  await page.waitForTimeout(MINUTES * 60_000); // let the agent collect real measurements
  await nav('Diagnostics', 'Diagnostics');
  await click('Run diagnostics');
  await page.waitForTimeout(75_000); // the agent collects the request with its next contact
  await shot('web-diagnostics');

  for (const [link, heading, file] of [
    ['Overview', 'Network overview', 'web-household-dashboard'],
    ['Gateways', 'Gateways', 'web-gateway-management'],
    ['Network history', /./, 'web-network-history'],
    ['Members', /./, 'web-household-members'],
    ['Notifications', /./, 'web-notifications'],
    ['Activity', /./, 'web-activity'],
    ['Settings', 'Household settings', 'web-household-settings'],
  ]) {
    await nav(link, heading);
    await page.waitForTimeout(1500);
    await shot(file);
  }
  await nav('Overview', 'Network overview');
  await click('Switch to light theme');
  await shot('web-household-dashboard-light');
  await click('Switch to dark theme');

  await page.getByRole('link', { name: /Account/ }).first().click();
  await page.waitForTimeout(1500);
  await shot('web-account-security');

  const phone = await context.newPage();
  await phone.setViewportSize({ width: 412, height: 915 });
  await phone.goto(page.url().replace(/\/account$/, ''));
  await phone.getByRole('heading', { name: 'Network overview' }).waitFor();
  await shot('web-household-dashboard-phone-width', phone);
  await phone.close();

  // Platform roles can only be granted with database access
  const grant = spawnSync('npm', ['run', 'admin:grant', '-w', 'server', '--', email, 'admin'], {
    encoding: 'utf8',
    env: { ...process.env, ...JSON.parse(readFileSync('.lab/secrets.json', 'utf8')), NODE_ENV: 'development', MONGODB_URI: 'mongodb://127.0.0.1:27118/homelink_lab' },
  });
  if (grant.status !== 0) throw new Error('grant failed: ' + grant.stderr);
  await context.clearCookies(); // a new role asks for a new sign-in
  await page.goto(WEB + '/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await click('Sign in');
  await page.getByRole('heading', { name: 'Network overview' }).waitFor();
  await page.goto(WEB + '/admin');
  await page.getByText('Feature configuration (read-only)').waitFor();
  await page.waitForTimeout(1500);
  await shot('web-administration');
} catch (e) {
  await page.screenshot({ path: `${out}/FAILED.jpg`, type: 'jpeg' });
  throw e;
} finally {
  running.kill();
  await browser.close();
}
