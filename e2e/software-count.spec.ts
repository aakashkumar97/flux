// The counters on the menu and the Software tab show Flux updates only; the apps card shows how many it offers.
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';

test('Router Features & Apps counts what it offers; menu and tab agree on Flux updates', async ({ page }) => {
  await signIn(page);
  await page.evaluate(() => (location.hash = 'software'));
  const card = page.locator('.panel').filter({ has: page.getByRole('heading', { name: /Router Features & Apps/ }) });
  await expect(card.locator('h2 .cnt-pill')).toBeVisible();
  const offered = await card.locator('.appgrid').getByText('Available', { exact: true }).count();
  expect(offered).toBeGreaterThan(0);
  await expect(card.locator('h2 .cnt-pill')).toHaveText(`${offered} available`);

  // Looking for package updates finds some, and moves neither counter.
  const counter = page.locator('nav .statechip.st-sched, [role="tab"] .statechip.st-sched');
  await expect(counter.first()).toBeAttached({ timeout: 20_000 }); // the demo has Flux updates waiting
  await page.waitForTimeout(1500);
  const counters = () => counter.allInnerTexts();
  const before = await counters();
  await page.getByRole('button', { name: 'Check for updates' }).last().click();
  await expect(page.getByRole('button', { name: 'Update all add-ons' })).toBeVisible();
  expect(await counters()).toEqual(before);
});
