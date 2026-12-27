// One way to sign in to access points on every page (user decision 2026-12-27): the person sees which routers get
// which password, each router stays signed in until logout, and nothing is sent to a router nobody chose (S-10).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { get } from 'svelte/store';
import { createMockRouter } from './helpers/mockRouter';
import { mockCall } from '../src/lib/mockUbus';
import { login, logout } from '../src/lib/ubus';
import {
  autoAuthenticateBeacons,
  getBeaconAuthState,
  getBeaconClient,
  invalidateBeaconSession,
  keepBeaconSessions,
  resetAllBeaconSessions,
  signInBeacon,
  signOutBeacon
} from '../src/lib/beaconSession';
import {
  signInRequest,
  signInToAp,
  signInToAps,
  startsTicked,
  startsWithGatewayPassword,
  trySignIn,
  type SignInTarget
} from '../src/lib/apSignIn';
import { forgetKnownAp, isKnownAp, noteKnownAp } from '../src/lib/knownAps';

const GW = 'gw-pass-1234!';
const A = '192.168.1.2';
const B = '192.168.1.3';
const mac = (ip: string) => `02:00:00:00:00:0${ip.at(-1)}`;

const local = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => local.get(k) ?? null,
    setItem: (k: string, v: string) => void local.set(k, v),
    removeItem: (k: string) => void local.delete(k)
  }
});

type Body = { params?: [string, string, string, { password?: string }?] };
/** Routers with a password each; `sent` lists every password that left for them. */
async function net(
  passwords: Record<string, string>,
  run: (n: { sent: string[]; ended: Set<string> }) => Promise<void>
) {
  const sent: string[] = [];
  /** Routers whose sessions are gone (restarted). */
  const ended = new Set<string>();
  const router = createMockRouter({
    handlers: {
      'session.login': () => ({
        ubus_rpc_session: 'a'.repeat(32),
        timeout: 1800,
        expires: 1800,
        acls: {},
        data: { username: 'root' }
      }),
      'session.destroy': () => ({}),
      'flux.mesh.nodes': () => ({
        nodes: Object.keys(passwords).map((ip) => ({
          ip,
          name: `ap-${ip.at(-1)}`,
          role: 'agent',
          mode: 'adopt',
          mac: mac(ip)
        }))
      }),
      'flux.ap.call': (p: { ip?: string; body?: Body }) => {
        const [, object, method, args] = p.body?.params ?? [];
        const ip = String(p.ip);
        const refuse = {
          ok: true,
          response: { jsonrpc: '2.0', id: 1, error: { code: -32002, message: 'Access denied' } }
        };
        if (object === 'session' && method === 'login') {
          sent.push(`${ip} ${args?.password}`);
          if (args?.password !== passwords[ip]) return refuse;
          ended.delete(ip);
        } else if (ended.has(ip)) return refuse;
        return mockCall('flux.ap', 'call', p as Record<string, unknown>);
      }
    }
  });
  resetAllBeaconSessions();
  local.clear();
  try {
    await login('root', GW);
    await run({ sent, ended });
  } finally {
    await logout().catch(() => {});
    resetAllBeaconSessions();
    router.restore();
  }
}
const opened = async () => {
  for (let i = 0; i < 50 && !get(signInRequest); i++) await new Promise((r) => setTimeout(r, 2));
  return get(signInRequest);
};

test('a router with its own password stays signed in until logout', () =>
  net({ [A]: 'its-own' }, async ({ sent }) => {
    await signInBeacon(A, 'root', 'its-own');
    invalidateBeaconSession(A); // it restarted
    assert.deepEqual((await autoAuthenticateBeacons([A])).succeeded, [A]);
    assert.deepEqual(sent, [`${A} its-own`, `${A} its-own`], 'the Gateway password never went there');

    await logout();
    await login('root', GW);
    await autoAuthenticateBeacons([A]);
    assert.equal(getBeaconAuthState(A).authenticated, false);
    assert.equal(sent.length, 2, 'logout forgets the password');
  }));

test('signing out of one router forgets its password too', () =>
  net({ [A]: 'its-own' }, async ({ sent }) => {
    await signInBeacon(A, 'root', 'its-own');
    await signOutBeacon(A);
    await autoAuthenticateBeacons([A]);
    assert.ok(!sent.slice(1).includes(`${A} its-own`));
  }));

test('after its password was changed to the Gateway’s, the remembered one gives way', () => {
  const passwords = { [A]: 'its-own' };
  return net(passwords, async ({ sent }) => {
    await signInBeacon(A, 'root', 'its-own');
    passwords[A] = GW;
    invalidateBeaconSession(A);
    assert.deepEqual((await autoAuthenticateBeacons([A])).succeeded, [A]);
    assert.deepEqual(sent.slice(1), [`${A} its-own`, `${A} ${GW}`]);
  });
});

test('idle sessions are kept alive; one that ended is signed in again; silence ends nothing', () =>
  net({ [A]: 'its-own' }, async ({ sent, ended }) => {
    await signInBeacon(A, 'root', 'its-own');
    await keepBeaconSessions();
    assert.equal(sent.length, 1, 'a good session needs no password');
    ended.add(A);
    await keepBeaconSessions();
    assert.equal(sent.length, 2);
    assert.equal(getBeaconAuthState(A).authenticated, true);

    const client = getBeaconClient(A);
    const call = client.call;
    client.call = () => Promise.reject(new Error('unreachable'));
    await keepBeaconSessions();
    client.call = call;
    assert.equal(getBeaconAuthState(A).authenticated, true);
  }));

test('the window opens before anything is sent; cancel sends nothing', () =>
  net({ [A]: GW, [B]: GW }, async ({ sent }) => {
    const result = signInToAps([A, B, A]);
    const r = await opened();
    assert.deepEqual(
      r?.targets.map((t) => [t.ip, t.name, t.kind, t.known]),
      [
        [A, 'ap-2', 'adopt', false],
        [B, 'ap-3', 'adopt', false]
      ]
    );
    r?.finish('cancel');
    assert.deepEqual(await result, { outcome: 'cancel', signedIn: [] });
    assert.deepEqual(sent, []);
    assert.equal(get(signInRequest), null);
  }));

test('one signed in, one refused: the page learns which; a router signed in before needs no window', () =>
  net({ [A]: GW, [B]: 'other' }, async () => {
    const result = signInToAps([A, B]);
    const [a, b] = (await opened())!.targets as [SignInTarget, SignInTarget];
    assert.deepEqual(await trySignIn(a, 'root', GW), { ok: true });
    assert.equal((await trySignIn(b, 'root', GW)).problem, 'password');
    get(signInRequest)?.finish('skip');
    assert.deepEqual(await result, { outcome: 'skip', signedIn: [A] });
    assert.equal(isKnownAp(mac(A)), true);
    assert.equal(isKnownAp(mac(B)), false, 'a refused router is not known');
    assert.equal(await signInToAp(A), true);
    assert.equal(get(signInRequest), null);
  }));

test('a second request replaces the first; logout closes the window', () =>
  net({ [A]: GW, [B]: GW }, async () => {
    const first = signInToAps([A]);
    await opened();
    const second = signInToAps([B]);
    assert.equal((await first).outcome, 'cancel');
    await opened();
    await logout();
    assert.equal((await second).outcome, 'cancel');
  }));

test('ticked in advance: only the chosen router, or Adopted APs this browser knows', () => {
  const t = (kind: SignInTarget['kind'], known: boolean): SignInTarget => ({ ip: A, name: 'x', kind, known });
  const many = [t('adopt', true), t('adopt', false), t('mon', true)];
  assert.deepEqual(
    many.map((x) => startsTicked(x, many)),
    [true, false, false]
  );
  const one = t('adopt', false);
  assert.equal(startsTicked(one, [one]), true, 'its own Sign in button was pressed');
  assert.equal(startsWithGatewayPassword(many), true);
  assert.equal(startsWithGatewayPassword([t('mon', true), t('other', false)]), false);
});

test('known access points: by MAC, forgotten on removal, garbage ignored', () => {
  local.clear();
  noteKnownAp('02:AA:00:00:00:01');
  assert.equal(isKnownAp('02:aa:00:00:00:01'), true);
  noteKnownAp('');
  noteKnownAp('<b>');
  assert.equal(isKnownAp(''), false);
  forgetKnownAp('02:aa:00:00:00:01');
  assert.equal(isKnownAp('02:aa:00:00:00:01'), false);
  local.set('flux-known-aps', '{broken');
  assert.equal(isKnownAp('02:aa:00:00:00:01'), false);
});

test('no page has its own way to sign in, or sends the person to Beacons for it', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => (statSync(`${dir}/${f}`).isDirectory() ? files(`${dir}/${f}`) : [`${dir}/${f}`]));
  for (const f of files('src').filter((x) => /\.(svelte|ts)$/.test(x))) {
    const s = readFileSync(f, 'utf8');
    assert.doesNotMatch(s, /Beacons page first|Open Manage to sign in|Sign in ›|Sign In All/, f);
    if (f.endsWith('.svelte') && !f.endsWith('ApAdminTab.svelte'))
      assert.doesNotMatch(s, /signInBeacon\(|signInAllBeacons\(/, f);
  }
});
