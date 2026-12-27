// One sign-in window for access points on every page (user decision 2026-12-27). In the demo every password works
// except "wrong".
import { expect, test, type Page } from '@playwright/test';
import { cardOverflow, signIn, squeezed, watchErrors } from './helpers';

const dialog = (page: Page) => page.getByRole('dialog');
const main = (page: Page) => page.locator('.main');

test('Devices: all at once, a router with its own password is asked for it in its row', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, '#devices');
  await main(page)
    .getByRole('button', { name: /^Sign in to all \(\d\)$/ })
    .click();
  const dlg = dialog(page);
  await expect(dlg.getByRole('heading')).toHaveText('Sign in to access points');
  await expect(dlg.getByRole('button', { name: 'Gateway password' })).toHaveAttribute('aria-pressed', 'true');
  // Never signed in from this browser: nothing is ticked, so nothing can be sent.
  await expect(dlg.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await expect(dlg.getByRole('button', { name: 'Sign in', exact: true })).toBeDisabled();

  await dlg.getByRole('checkbox', { name: /office-beacon/ }).check();
  await dlg.getByRole('button', { name: 'Another password' }).click();
  await dlg.getByLabel('Password', { exact: true }).fill('wrong');
  await dlg.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dlg.getByText('Wrong password')).toBeVisible();
  await dlg.getByLabel('Password of office-beacon').fill('right');
  await dlg.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('.toast')).toContainText('Signed in to office-beacon.');
  await expect(page).toHaveURL(/devices/);

  const reopen = async () => {
    await page.reload();
    await page
      .getByRole('button', { name: /^Sign in/ })
      .first()
      .click();
    await main(page)
      .getByRole('button', { name: /^Sign in to all/ })
      .click();
  };
  // A page reload keeps it signed in, so only the others are listed.
  await reopen();
  await expect(dialog(page).getByRole('checkbox').first()).toBeVisible();
  await expect(dialog(page).getByRole('checkbox', { name: /office-beacon/ })).toHaveCount(0);
  // A new session in the same browser: known, so ticked in advance; the others are not.
  await page.evaluate(() => sessionStorage.clear());
  await reopen();
  await expect(dialog(page).getByRole('checkbox', { name: /office-beacon/ })).toBeChecked();
  await expect(dialog(page).getByRole('checkbox', { checked: true })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('Mesh Wi-Fi: a row signs in on top of the page, and the row can be used', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, '#mesh');
  const row = page.locator('.bh-row').filter({ hasText: 'office-beacon' });
  await row.getByRole('button', { name: 'Sign in to office-beacon' }).click();
  await expect(dialog(page).getByRole('heading')).toHaveText('Sign in to office-beacon');
  await dialog(page).getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page).toHaveURL(/mesh/);
  await expect(row.getByRole('button', { name: 'Set up' })).toBeVisible();
  await expect(row.getByRole('button', { name: /^Sign in/ })).toHaveCount(0);
  await page
    .locator('.bh-row')
    .getByRole('button', { name: /^Manage / })
    .click();
  await expect(page).toHaveURL(/#beacons/);
  expect(errors).toEqual([]);
});

test('the same window from Channel Scanner, Parental Controls, Config Health and Beacons', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page);
  for (const id of ['channels', 'parental', 'health', 'beacons', 'devices']) {
    await page.evaluate((h) => (location.hash = h), id);
    await main(page)
      .getByRole('button', { name: /^Sign in to all/ })
      .click();
    await expect(dialog(page).getByRole('heading'), id).toHaveText('Sign in to access points');
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog(page)).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('Channel Scanner: the first Wi-Fi scan runs after the card has loaded', async ({ page }) => {
  await signIn(page, '#channels');
  await page.locator('.ac-router').first().waitFor();
  await expect(page.getByRole('button', { name: 'Rescan' })).toBeEnabled({ timeout: 20_000 });
  await expect(main(page).getByRole('button', { name: /^Sign in to all/ })).toBeVisible();
});

test('Beacons > Manage has the same form; a refused Gateway password asks for the router’s own', async ({ page }) => {
  await signIn(page, '#beacons');
  await main(page).getByRole('button', { name: 'Manage', exact: true }).locator('visible=true').first().click();
  const form = page.locator('form.asi');
  await form.getByRole('button', { name: 'Another password' }).click();
  await form.getByLabel('Password', { exact: true }).fill('wrong');
  await form.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(form.getByRole('alert')).toBeVisible();
  await form.getByRole('button', { name: 'Gateway password' }).click();
  await form.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(page.locator('.ap-tabs')).toBeVisible();
});

test('a router without HTTPS: nothing is sent over plain HTTP until it is allowed', async ({ page }) => {
  await signIn(page, '#mesh');
  const row = page.locator('.bh-row').filter({ hasText: 'garage-ap' });
  await row.getByRole('button', { name: 'Sign in to garage-ap' }).click();
  await dialog(page).getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog(page)).toContainText('does not answer over HTTPS');
  await dialog(page).getByRole('button', { name: 'Allow HTTP and sign in' }).click();
  await expect(dialog(page)).toBeHidden();
});

for (const width of [320, 375, 1024]) {
  test(`the window fits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await signIn(page, '#devices');
    await main(page)
      .getByRole('button', { name: /^Sign in to all/ })
      .click();
    await dialog(page).getByRole('button', { name: 'Another password' }).click();
    expect(await dialog(page).evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
    expect(await cardOverflow(page)).toEqual([]);
    expect(await squeezed(page)).toEqual([]);
  });
}

test('Beacons: an access point that did not prove itself is marked, not ticked, and paired by signing in', async ({
  page
}) => {
  const errors = watchErrors(page);
  await signIn(page, '?unpaired=192.168.1.2#beacons');
  const chip = main(page).getByText('Not paired', { exact: true }).filter({ visible: true });
  await expect(chip).toHaveCount(1);
  await main(page)
    .getByRole('button', { name: /^Sign in to all/ })
    .click();
  const dlg = dialog(page);
  await expect(dlg.getByText('Not paired', { exact: true })).toBeVisible();
  const box = dlg.getByRole('checkbox', { name: /192\.168\.1\.2/ });
  await expect(box).not.toBeChecked();
  await box.check();
  await dlg.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dlg).toBeHidden();
  await expect(chip).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Software: a router that is not signed in has its own Sign in button, also when an update is waiting', async ({
  page
}) => {
  const errors = watchErrors(page);
  await signIn(page, '#software');
  const row = main(page).locator('tr, .mcard').filter({ hasText: '192.168.1.2' }).filter({ visible: true });
  const signInHere = row.getByRole('button', { name: 'Sign in to office-beacon' });
  await expect(signInHere).toBeVisible();
  await expect(row.getByText('0.1.4-r1')).toBeVisible();
  await signInHere.click();
  await expect(dialog(page).getByRole('heading')).toHaveText('Sign in to office-beacon');
  await dialog(page).getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('.toast')).toContainText('Signed in to office-beacon.');
  await expect(signInHere).toHaveCount(0);
  await expect(row.getByRole('button', { name: 'Update', exact: true })).toBeVisible();
  await expect(dialog(page), 'it only signs in, no update is started').toHaveCount(0);
  expect(await squeezed(page)).toEqual([]);
  expect(errors).toEqual([]);
});
