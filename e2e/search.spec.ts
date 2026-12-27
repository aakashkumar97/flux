// Global search opens the page and sub tab of a card and marks it.
import { test, expect, type Page } from '@playwright/test';
import { signIn, watchErrors } from './helpers';

async function pick(page: Page, text: string, where: string) {
  await page.keyboard.press('Control+k');
  await page.locator('.cmd-in input').fill(text);
  await page.locator('.cmd-item', { hasText: where }).first().click();
}

test('a page, a card, a sub tab, a card inside a sub tab, and a card that is not shown now', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page);
  const hit = page.locator('.search-hit');

  await pick(page, 'packet steering', 'Packet Steering');
  await expect(page.locator('.main h1')).toHaveText('Packet Steering');

  await pick(page, 'internet status light', 'LED Config');
  await expect(hit).toContainText('Internet status light');
  await expect(hit).toBeInViewport();

  await pick(page, 'dns & local names', 'Local Network');
  await expect(page.locator('.seg button.active', { hasText: 'DNS & Local Names' })).toBeVisible();

  await pick(page, 'cron jobs', 'Scheduled Tasks');
  await expect(hit).toContainText('Cron Jobs');
  await expect(hit).toBeInViewport();

  await pick(page, 'add led configuration rule', 'LED Config');
  await expect(page.locator('.toast')).toContainText('not shown right now', { timeout: 12_000 });
  expect(errors).toEqual([]);
});
