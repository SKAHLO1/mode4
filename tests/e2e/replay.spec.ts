import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { download, run } from '../band-room.ts';

type Loose = Record<string, unknown>;
const recovery = () =>
  JSON.parse(readFileSync(resolve('fixtures/recovery.json'), 'utf8')) as { meta: Loose; events: Loose[] };

const APP = pathToFileURL(resolve('dist/index.html')).href;
const problems = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  problems.set(page, list);
  page.on('pageerror', (error) => list.push(error.message));
  page.on('console', (message) => message.type() === 'error' && list.push(message.text()));
  page.on('request', (request) => {
    if (!request.url().startsWith('data:') && request.url() !== APP) list.push(`request to ${request.url()}`);
  });
  await page.goto(APP);
});
test.afterEach(async ({ page }) => {
  expect(problems.get(page), 'no errors and no network requests').toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll').toBe(true);
});

const eligibility = (page: Page) => page.getByTestId('eligibility');
const position = (page: Page) => page.getByTestId('position');
const seek = (page: Page, index: number) => page.getByLabel('Position in the run').fill(String(index));
const choose = (page: Page, label: string) => page.getByLabel('Run to replay').selectOption({ label });
const load = (page: Page, value: unknown) =>
  page.locator('#recording-file').setInputFiles({
    name: 'run.json',
    mimeType: 'application/json',
    buffer: Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)),
  });

test('excluding the last check shows both outcomes, and restoring matches the original', async ({ page }) => {
  await expect(eligibility(page)).toContainText('Ready');
  const summary = (await page.getByTestId('summary').textContent()) ?? '';
  await page.getByRole('button', { name: 'Exclude result' }).click();
  await expect(eligibility(page)).toContainText('Hold');
  await expect(page.getByTestId('recorded')).toContainText('Released');
  await expect(page.getByTestId('original')).toHaveText('Ready');
  await expect(page.getByTestId('simulated')).toHaveText('Hold');
  await expect(page.getByText('This evidence does not support the recorded release.')).toBeVisible();
  await page.getByRole('button', { name: 'Restore event 27' }).click();
  await expect(eligibility(page)).toContainText('Ready');
  await expect(page.getByTestId('summary')).toHaveText(summary);
});

test('moving back hides later observations and changes the scene', async ({ page }) => {
  await page.getByRole('button', { name: /^Event 14,/ }).click();
  await expect(position(page)).toHaveText('Event 14 of 28');
  await expect(eligibility(page)).toContainText('Hold');
  await expect(page.getByTestId('observed')).toHaveText('Empty');
  await expect(page.getByTestId('sprout')).toHaveClass(/gone/);
  await expect(page.getByTestId('recorded')).toContainText('No verdict yet');
  await expect(page.getByText('14 later events hidden')).toBeVisible();
  await expect(page.locator('#history')).not.toContainText('Ownership transferred');
  await expect(page.getByRole('button', { name: 'Event 16, Relay, not reached yet' })).toBeAttached();
  await seek(page, 21);
  await expect(page.getByTestId('summary')).toContainText('needs a fresh check on 3a904fe');
});

test('reload discards simulations', async ({ page }) => {
  await page.getByRole('button', { name: 'Exclude result' }).click();
  await expect(eligibility(page)).toContainText('Hold');
  await page.reload();
  await expect(eligibility(page)).toContainText('Ready');
});

test('changing the run resets the simulation', async ({ page }) => {
  await page.getByRole('button', { name: 'Exclude result' }).click();
  await choose(page, 'A clean run');
  await expect(eligibility(page)).toContainText('Ready');
  await choose(page, 'Pocket Garden');
  await expect(eligibility(page)).toContainText('Ready');
});

test('every bundled run shows its calculated outcome and its origin', async ({ page }) => {
  const outcomes: Record<string, string> = {
    'Pocket Garden, practice run': 'Ready',
    'A clean run': 'Ready',
    'A lost handoff part': 'Ready',
    'A missing requirement': 'Hold',
    'An outdated approval': 'Hold',
    'A writer approves itself': 'Hold',
    'A late arrival': 'Ready',
    'Two results disagree': 'Ready',
    'Out of attempts': 'Blocked',
  };
  for (const [title, outcome] of Object.entries(outcomes)) {
    await choose(page, title);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(eligibility(page), title).toContainText(outcome);
    await expect(page.locator('.origin')).toHaveText(title.includes('practice') ? 'Local practice run' : 'Demonstration data');
  }
});

test('playback runs, changes speed, pauses and finishes', async ({ page }) => {
  await page.getByLabel('Playback speed').selectOption('4');
  await page.getByRole('button', { name: 'Play replay' }).click();
  // A slow machine can step past any one event between two looks, so wait for movement.
  await expect(position(page)).toHaveText(/^Event ([2-9]|1\d|2[0-7]) of 28$/);
  await page.getByRole('button', { name: 'Pause replay' }).click();
  const paused = (await position(page).textContent()) ?? '';
  await page.waitForTimeout(700);
  await expect(position(page)).toHaveText(paused);
  await seek(page, 25);
  await page.getByRole('button', { name: 'Play replay' }).click();
  await expect(position(page)).toHaveText('Event 28 of 28');
  await expect(page.getByRole('button', { name: 'Play replay' })).toBeVisible();
});

test('previous and next stop at the ends', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Next event' })).toBeDisabled();
  await page.getByRole('button', { name: 'Previous event' }).click();
  await expect(position(page)).toHaveText('Event 27 of 28');
  await seek(page, 0);
  await expect(page.getByRole('button', { name: 'Previous event' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Exclude result' })).toBeDisabled();
});

test('requirements filter the history', async ({ page }) => {
  const filter = page.getByRole('group', { name: 'Filter by requirement' });
  await filter.getByRole('button', { name: /R07/ }).click();
  await expect(page.locator('#history')).not.toContainText('Watering is counted');
  await expect(page.locator('#history')).toContainText('Pip is back');
  await filter.getByRole('button', { name: 'All' }).click();
  await expect(page.locator('#history')).toContainText('Watering is counted');
});

test('the safeguards open their source events', async ({ page }) => {
  await page.getByRole('button', { name: /^R07 on 8bd210e: Failed/ }).click();
  await expect(page.locator('#ticket-title')).toHaveText('An empty pot');
  await seek(page, 27);
  await page.getByRole('tab', { name: /Recovery/ }).click();
  await expect(page.getByText('1 of 1 used')).toBeVisible();
  await page.getByRole('button', { name: 'Open ev16' }).click();
  await expect(page.locator('#ticket-title')).toHaveText('Ownership transferred');
  await page.getByRole('tab', { name: /Handoffs/ }).click();
  await expect(page.getByText('Nothing has been handed over in this assignment yet.')).toBeVisible();
});

test('open conditions lead to the evidence behind them', async ({ page }) => {
  await choose(page, 'A writer approves itself');
  await expect(page.getByText('Revive helped write this revision').first()).toBeVisible();
  await page.locator('.conditions').getByRole('button', { name: /^Open/ }).click();
  await expect(page.locator('#ticket-title')).toHaveText('The writer checks itself');
});

test('late work is explained', async ({ page }) => {
  await choose(page, 'A late arrival');
  await page.getByRole('tab', { name: /Recovery/ }).click();
  await page.locator('#protocol').getByRole('button', { name: 'Open ev25' }).click();
  await expect(page.locator('.event-note')).toContainText('kept for inspection only');
});

test('comparison never turns unknown spend into zero', async ({ page }) => {
  const table = page.locator('#compare');
  await expect(table.getByRole('row', { name: /Model spend/ })).toContainText('Not recorded');
  await table.getByLabel('Compare with').selectOption({ label: 'Out of attempts' });
  await expect(table.getByRole('row', { name: /Final result/ })).toContainText('Blocked');
});

test('imports a recording, keeps markup as text, and clears it', async ({ page }) => {
  const value = recovery();
  value.meta.title = '<img src=x onerror=alert(1)>';
  const final = value.events.findLast((event) => event.kind === 'check') as Loose;
  Object.assign(final, { title: '<script>alert(1)</script>', evidenceRef: 'https://example.com/track?me' });
  await page.getByRole('button', { name: 'Open recording' }).click();
  await load(page, value);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('<img src=x onerror=alert(1)>');
  await expect(page.locator('.origin')).toHaveText('Imported file');
  await expect(page.getByText('Mode4 cannot confirm that')).toBeVisible();
  await page.getByRole('button', { name: 'Previous event' }).click();
  await expect(page.locator('#ticket-title')).toHaveText('<script>alert(1)</script>');
  await expect(page.locator('main a')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open recording' }).click();
  await page.getByRole('button', { name: 'Clear imported data' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pocket Garden');
});

test('explains bad files, stays usable, and then accepts a good one', async ({ page }) => {
  await page.getByRole('button', { name: 'Open recording' }).click();
  const alert = page.getByRole('alert');
  await load(page, '{ not json');
  await expect(alert).toContainText('not valid JSON');
  await load(page, { exportedAt: '', filters: {}, messages: [], room: {}, scope: 'full' });
  await expect(alert).toContainText('No agent named Relay');
  const broken = recovery();
  delete broken.events[3]?.seq;
  await load(page, broken);
  await expect(alert).toContainText('events[3].seq');
  await load(page, ' '.repeat(10 * 1024 * 1024 + 1));
  await expect(alert).toContainText('The limit is 10 MB');
  await load(page, recovery());
  await expect(page.locator('.origin')).toHaveText('Imported file');
});

test('replays a BAND room, and holds when a record cannot be read', async ({ page }) => {
  await page.getByRole('button', { name: 'Open recording' }).click();
  await load(page, download(run()));
  await expect(page.locator('.origin')).toHaveText('BAND room download');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Invented room');
  await expect(eligibility(page)).toContainText('Ready');
  await expect(page.locator('.origin-note')).toContainText('People sent 1 message');
  const messages = run();
  const results = messages[9] as (typeof messages)[number];
  results.content = results.content.replace('| pass |', '| mostly |');
  await page.getByRole('button', { name: 'Open recording' }).click();
  await load(page, download(messages));
  await expect(eligibility(page)).toContainText('Hold');
  await expect(page.getByText(/could not be read/).first()).toBeVisible();
});

test('a conflicting copy holds the decision', async ({ page }) => {
  const value = recovery();
  value.events.push({ ...value.events.at(-2), observed: 'Moss' });
  await page.getByRole('button', { name: 'Open recording' }).click();
  await load(page, value);
  await expect(eligibility(page)).toContainText('Hold');
  await expect(page.getByTestId('summary')).toContainText('Two different events share the ID');
});

test('long recordings and long text stay inside the page', async ({ page }) => {
  const value = recovery();
  const check = value.events.at(-2) as Loose;
  const long = 'unbroken'.repeat(60);
  Object.assign(check, { title: long, source: long, evidenceRef: long, observed: long });
  (value.events[8] as Loose).revision = 'a'.repeat(64);
  for (let index = 0; index < 3000; index += 1) value.events.push({ ...value.events[7], id: `fill-${index}`, seq: 100 + index });
  await page.getByRole('button', { name: 'Open recording' }).click();
  await load(page, value);
  await expect(position(page)).toHaveText('Event 3028 of 3028');
  await seek(page, 26);
  await expect(page.locator('#ticket-title')).toHaveText(long);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await seek(page, 8);
  await expect(page.locator('.revision code')).toHaveText('a'.repeat(64));
});

test('works from the keyboard alone', async ({ page }) => {
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to the replay' })).toBeFocused();
  await page.keyboard.press('Enter');
  for (let guard = 0; guard < 20; guard += 1) {
    await page.keyboard.press('Tab');
    if (await page.locator('.dot:focus').count()) break;
  }
  await expect(page.locator('.dot.active')).toBeFocused();
  expect(await page.locator('.dot.active').evaluate((node) => getComputedStyle(node).outlineStyle)).toBe('solid');
  await page.keyboard.press('ArrowLeft');
  await expect(position(page)).toHaveText('Event 27 of 28');
  await expect(page.getByRole('button', { name: /^Event 27,/ })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(position(page)).toHaveText('Event 1 of 28');
  await page.getByRole('tab', { name: /Evidence/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: /Recovery/ })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Open recording' }).press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Open recording' })).toBeFocused();
});

test('respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'Previous event' }).click();
  expect(await page.locator('.ticket-body').evaluate((node) => getComputedStyle(node).animationName)).toBe('none');
});

test('copies the full revision, or says what to do instead', async ({ page }) => {
  await page.getByRole('button', { name: 'Copy the full revision' }).click();
  await expect(page.locator('.copy')).toHaveText(/Copied|Select the text to copy it/);
});

test('has no detectable accessibility problems, including contrast', async ({ page }) => {
  // Five full scans of the page. Each is slow when every worker is busy.
  test.slow();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const scan = async (name: string) => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((item) => `${item.id}: ${item.nodes.map((node) => node.target).join(' | ')}`), name).toEqual([]);
  };
  await scan('ready');
  await page.getByRole('button', { name: 'Exclude result' }).click();
  await page.getByRole('button', { name: 'Previous event' }).click();
  await scan('simulated');
  await page.getByRole('button', { name: /^Event 14,/ }).click();
  for (const name of [/Handoffs/, /Recovery/]) {
    await page.getByRole('tab', { name }).click();
    await scan(String(name));
  }
  await page.getByRole('button', { name: 'Open recording' }).click();
  await load(page, '{');
  await expect(page.getByRole('alert')).toContainText('not valid JSON');
  await scan('import error');
});
