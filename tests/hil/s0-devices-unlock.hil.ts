// Devices > Sign in on the Gateway (R1) with an empty password (HW-24): R2 has no root
// password, so it signs in; with a temporary password set on R2 the router itself refuses the empty one.
// The temporary password is removed afterwards (blank login verified).
import { test, expect, type Page } from '@playwright/test';
import { GW, AP, sh, trySh } from './lib/router';
import { signIn, openRoute, toasts, useGatewayPassword } from './lib/ui';

const main = (page: Page) => page.locator('.main');
const blank = () => sh(AP, "sed -n 's/^root:\\([^:]*\\):.*/\\1/p' /etc/shadow").trim() === '';

test.afterAll(() => {
  if (!blank()) { console.log('DV4 afterAll: removing the temporary R2 password'); sh(AP, 'passwd -d root'); }
  expect(blank(), 'R2 root password empty again').toBe(true);
});

async function unlock(page: Page) {
  await signIn(page, GW);
  await openRoute(page, 'devices');
  await main(page).getByRole('button', { name: 'Sign in', exact: true }).first().click();
}

test('@mutate @dv4 DV4 Devices sign-in with an empty password: works with no password, refused with one', async ({ page }) => {
  test.setTimeout(240_000);
  expect(blank(), 'R2 starts with no password').toBe(true);
  await unlock(page);
  expect(await useGatewayPassword(page), 'sign-in window shown').toBe(true);
  await expect.poll(() => toasts(page), { timeout: 20_000 }).toContainEqual(expect.stringMatching(/^Signed in to /));
  await expect(main(page).getByRole('button', { name: 'Sign in', exact: true }), 'nothing left to sign in').toHaveCount(0);

  sh(AP, "printf 'HilTmp-dv4-9x\\nHilTmp-dv4-9x\\n' | passwd root >/dev/null 2>&1");
  expect(blank(), 'temporary password set').toBe(false);
  await page.context().clearCookies();
  await page.evaluate(() => sessionStorage.clear());
  await unlock(page);
  // Refused: the window stays open and asks for the router's own password.
  await page.locator('form.asi .asi-go').click();
  await expect(page.locator('form.asi').getByRole('alert')).toContainText('Invalid username or password', { timeout: 30_000 });
  await expect(page.locator('form.asi').getByLabel('Password', { exact: true })).toBeVisible();
  const login = trySh(AP, `ubus call session login '{"username":"root","password":""}'`);
  expect(login, 'R2 itself refuses the empty password').toBeNull();
});
