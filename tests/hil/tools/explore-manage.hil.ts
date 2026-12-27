// Dev aid: R1 Beacons > Manage R2 (signed in with the Gateway password) > a tab, dump it. No writes.
import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { signIn, openRoute, useGatewayPassword } from '../lib/ui';

test('@exploremanage', async ({ page }) => {
  await signIn(page, '192.168.1.1');
  await openRoute(page, 'beacons');
  await page.locator('.main tr').filter({ hasText: '192.168.1.2' }).getByRole('button', { name: 'Manage' }).click();
  expect(await useGatewayPassword(page), 'sign-in form shown').toBe(true);
  await page.waitForTimeout(4000);
  await page.locator('.main').getByRole('button', { name: process.env.HIL_TAB ?? 'Wi-Fi', exact: true }).click();
  await page.waitForTimeout(5000);
  writeFileSync('tests/hil/.results/aria/manage-tab.yaml', await page.locator('.main').ariaSnapshot());
  await page.screenshot({ path: 'tests/hil/.results/aria/manage-tab.png', fullPage: true });
});
