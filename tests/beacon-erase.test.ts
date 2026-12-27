// U-ERASE (S-13): an access point that leaves the network keeps no Wi-Fi password, saved copy or shared admin
// password. The router side runs for real in scripts/test/erase-checks.sh.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newPasswordProblem, sharedAdminPassword, leaveFromHere } from '../src/lib/beaconErase';
import { removeBeaconFromNetwork } from '../src/lib/meshSync';
import { resetAllBeaconSessions, signInBeacon } from '../src/lib/beaconSession';
import { login, logout } from '../src/lib/ubus';
import { apCallBody, createMockRouter } from './helpers/mockRouter';

const IP = '192.168.1.2';
const NEW = 'Brand-New-Pass-77';
type Wifi = Record<string, Record<string, string>>;
const adoptedWifi = (): Wifi => ({
  radio0: { '.type': 'wifi-device', band: '5g' },
  main: { '.type': 'wifi-iface', mode: 'ap', network: 'lan', ssid: 'Home', key: 'gateway-wifi-key' },
  guest: { '.type': 'wifi-iface', mode: 'ap', network: 'guest', ssid: 'Mine', key: 'its-own-key' }
});

/** A Gateway with one signed-in access point; `order` records what reaches the access point. */
function setup(o: { info?: object; password?: boolean; leave?: (wifi: Wifi) => unknown; apPassword?: string } = {}) {
  const order: string[] = [];
  let wifi = adoptedWifi();
  let apPassword = o.apPassword ?? 'gateway-admin';
  let removed = false;
  const session = { ubus_rpc_session: 'f'.repeat(32), data: { username: 'root' }, acls: { 'access-group': { flux: ['read', 'write'] } } };
  const router = createMockRouter({
    handlers: {
      'session.login': () => session,
      'flux.ap.probe': () => ({ ok: true, scheme: 'https', tls: true }),
      'flux.mesh.remove_node': () => { removed = true; return { ok: true }; },
      'flux.ap.call': (p: Record<string, unknown>) => {
        const [, object, method, args] = apCallBody(p).params as [string, string, string, Record<string, unknown>];
        const reply = (code: number, body?: unknown) => ({ ok: true, scheme: 'https', response: { result: body === undefined ? [code] : [code, body] } });
        const name = `${object}.${method}`;
        if (name === 'session.login') return args.password === apPassword ? reply(0, session) : reply(6);
        if (name === 'flux.mesh.info') return reply(0, o.info ?? { erase_on_leave: true });
        if (name === 'flux.mesh.status') return reply(0, { role: 'agent' });
        if (name === 'uci.get' && args.config === 'wireless') return reply(0, { values: wifi });
        if (name === 'luci.setPassword') {
          order.push('password');
          if (o.password === false) return reply(0, { result: false });
          apPassword = String(args.password);
          return reply(0, { result: true });
        }
        if (name === 'flux.mesh.leave') {
          order.push(`leave erase=${String(args.erase)}`);
          if (o.leave) return reply(0, o.leave(wifi));
          wifi = { radio0: wifi.radio0!, guest: wifi.guest! };
          return reply(0, { ok: true, erased: true });
        }
        return reply(0, {});
      }
    }
  });
  return { router, order, removed: () => removed, apPassword: () => apPassword };
}

async function withAp(o: Parameters<typeof setup>[0], run: (s: ReturnType<typeof setup>) => Promise<void>) {
  const s = setup(o);
  resetAllBeaconSessions();
  try {
    await login('root', 'gateway-admin');
    await signInBeacon(IP, 'root', o?.apPassword ?? 'gateway-admin');
    await run(s);
  } finally {
    await logout().catch(() => {});
    resetAllBeaconSessions();
    s.router.restore();
  }
}
const remove = (password: string, more: object = {}) =>
  removeBeaconFromNetwork({ ip: IP, name: 'office', mode: 'adopt', restoreSnapshot: false, erase: { password }, verifyLeaveMs: 0, ...more });

test('Remove with erase: new admin password first, then leave, then the settings are read again', async () => {
  await withAp({}, async (s) => {
    const r = await remove(NEW);
    assert.deepEqual(s.order, ['password', 'leave erase=true']);
    assert.equal(s.apPassword(), NEW);
    assert.equal(r.erased, true);
    assert.equal(r.gatewayRemoved, true);
    assert.match(r.message, /passwords were erased from it\. Its admin password is the new one/);
  });
});

test('a password that is still there is said, not hidden, whatever the router answers', async () => {
  await withAp({ leave: () => ({ ok: true, erased: true }) }, async () => {
    const r = await remove(NEW);
    assert.equal(r.erased, false);
    assert.match(r.message, /still has a Wi-Fi password/);
  });
  await withAp({ leave: () => ({ ok: true, erased: false }) }, async () => {
    assert.equal((await remove('')).erased, false);
  });
});

test('nothing changes when the router cannot erase or refuses the new password', async () => {
  await withAp({ info: { usteer_active: true } }, async (s) => {
    const r = await remove(NEW);
    assert.match(r.message, /Nothing was changed\. office runs an older Flux/);
    assert.deepEqual(s.order, []);
    assert.equal(s.removed(), false);
  });
  await withAp({ password: false }, async (s) => {
    const r = await remove(NEW);
    assert.match(r.message, /office was not removed\..*old password still works/);
    assert.deepEqual(s.order, ['password']);
    assert.equal(s.removed(), false);
  });
});

test('a router that did not leave stays in the list, so its passwords are not forgotten', async () => {
  await withAp({ leave: () => ({ ok: false, message: 'busy' }) }, async (s) => {
    const r = await remove('');
    assert.equal(r.gatewayRemoved, false);
    assert.equal(s.removed(), false);
    assert.match(r.message, /nothing was erased and it stays in the list/);
  });
});

test('without erase, and when it is only dropped from the list, the router is not touched more than before', async () => {
  await withAp({}, async (s) => {
    const r = await removeBeaconFromNetwork({ ip: IP, mode: 'adopt', erase: null });
    assert.deepEqual(s.order, ['leave erase=undefined']);
    assert.equal(r.erased, undefined);
  });
  await withAp({}, async (s) => {
    await remove(NEW, { dropOnly: true });
    assert.deepEqual(s.order, []);
    assert.equal(s.removed(), true);
  });
});

test('a Monitored AP keeps its own Wi-Fi; its copies of other routers are what is erased', async () => {
  await withAp({ leave: () => ({ ok: true, erased: true }) }, async () => {
    const r = await remove('', { mode: 'monitor' });
    assert.equal(r.erased, true);
  });
});

test('the new admin password is asked for exactly when the Gateway password is, or may be, in use', async () => {
  const says = (ok: boolean | Error) => ({ checkPassword: () => (ok instanceof Error ? Promise.reject(ok) : Promise.resolve(ok)) });
  assert.equal(await sharedAdminPassword(says(true)), 'unknown', 'this tab does not have the Gateway password');
  await withAp({}, async () => {
    assert.equal(await sharedAdminPassword(says(true)), 'shared');
    assert.equal(await sharedAdminPassword(says(false)), 'own');
    assert.equal(await sharedAdminPassword(says(new Error('timeout'))), 'unknown');
    assert.match(newPasswordProblem('shared', ''), /Enter a new admin password/);
    assert.match(newPasswordProblem('unknown', 'gateway-admin'), /Gateway’s password/);
    assert.notEqual(newPasswordProblem('shared', 'short'), '');
  });
  assert.equal(newPasswordProblem('shared', NEW), '');
  assert.equal(newPasswordProblem('unknown', ''), '');
  assert.equal(newPasswordProblem('own', ''), '');
});

test('leaving from the access point itself: same steps, a refusal is an error', async () => {
  let wifi = adoptedWifi();
  let refuse = false;
  const router = createMockRouter({
    handlers: {
      'flux.mesh.info': () => ({ erase_on_leave: true }),
      'uci.get': () => ({ values: wifi }),
      'flux.mesh.leave': (p: Record<string, unknown>) => {
        if (refuse) return { ok: false, message: 'Connect its network cable first' };
        assert.equal(p.erase, true);
        wifi = { guest: wifi.guest! };
        return { ok: true, erased: true, restored: false };
      }
    }
  });
  try {
    const r = await leaveFromHere({ restore: false, monitored: false, erase: { password: '' } });
    assert.match(r.erased, /were erased/);
    refuse = true;
    await assert.rejects(leaveFromHere({ restore: false, monitored: false, erase: null }), /network cable first/);
  } finally {
    router.restore();
  }
});

test('every dialog in which a router leaves offers it, ticked, and the router removes all saved copies', () => {
  for (const f of ['src/components/beacons/BeaconsRemoveModal.svelte', 'src/components/MeshMembershipBanner.svelte']) {
    const s = readFileSync(f, 'utf8');
    assert.match(s, /<EraseSecrets/, f);
    assert.match(s, /let erase = \$state\(true\)/, f);
  }
  const sh = readFileSync('openwrt/files-mesh/usr/libexec/rpcd/flux.mesh', 'utf8');
  assert.match(sh, /rm -rf \/etc\/flux\/snapshots \/etc\/flux\/history \/var\/run\/flux-history \/etc\/flux\/restore-guard/);
});
