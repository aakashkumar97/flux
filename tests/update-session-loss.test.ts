// User bug 2026-12-26: updating Flux on the Adopted AP and the Gateway together. The AP was updated, but
// flux-mesh restarted rpcd while installing, which drops every session, so Flux could not read the result:
// it called the update failed, held the Gateway back and kept showing the AP's old check for 12 hours.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyFleetUpdates, applyUpdate, refreshFleetUpdateChecks } from '../src/lib/update';
import { getBeaconAuthState, resetAllBeaconSessions, signInAllBeacons } from '../src/lib/beaconSession';
import { login, logout } from '../src/lib/ubus';
import { reloginRequired } from '../src/lib/stores';
import { createMockRouter } from './helpers/mockRouter';

const AP = '192.168.1.2';
const CACHE = 'flux-fleet-updates-v1';
const NAMES = ['flux', 'flux-full', 'flux-mesh'];

/** A router with Flux 0.3.0 and 0.3.1 in the feed; installing flux-mesh drops every session, like rpcd restart. */
class Box {
  versions: Record<string, string> = Object.fromEntries(NAMES.map((n) => [n, '0.3.0-r1']));
  sessions = new Set<string>();
  added: string[] = [];
  password: string;
  /** What the package feed has. */
  feed = '0.3.1-r1';
  /** Answers sign-ins only. */
  broken = false;
  private n = 0;
  constructor(password: string) {
    this.password = password;
  }
  call(sid: string, object: string, method: string, p: Record<string, unknown>): [number, unknown?] {
    if (object === 'session' && method === 'login') {
      if (p.password !== this.password) return [6];
      const id = (++this.n).toString(16).padStart(32, 'a');
      this.sessions.add(id);
      return [
        0,
        {
          ubus_rpc_session: id,
          timeout: 1800,
          expires: 1800,
          acls: { 'access-group': { flux: ['read', 'write'] } },
          data: { username: 'root' }
        }
      ];
    }
    if (!this.sessions.has(sid)) return [6];
    if (this.broken) return [4];
    if (object === 'session') return [0, { access: true }];
    if (object === 'flux.mesh') return [0, method === 'nodes' ? { nodes: [] } : { role: 'agent' }];
    if (object === 'file' && method === 'read') return [0, { data: 'https://example.org/flux/packages.adb\n' }];
    if (object === 'file' && method === 'exec') {
      const args = (p.params ?? []) as string[];
      if (args[0] === 'update') return [0, { code: 0, stdout: 'OK\n' }];
      if (args.includes('--upgradable')) {
        const old = NAMES.filter((x) => this.versions[x] !== this.feed);
        return [
          0,
          {
            code: 0,
            stdout: old
              .map((x) => `${x}-${this.feed} noarch {flux} (GPL) [upgradable from: ${x}-${this.versions[x]}]\n`)
              .join('')
          }
        ];
      }
      if (args[0] === 'add') {
        const name = String(args.at(-1));
        this.versions[name] = this.feed;
        this.added.push(name);
        if (name === 'flux-mesh') this.sessions.clear();
        return [0, { code: 0, stdout: 'OK\n' }];
      }
      return [
        0,
        { code: 0, stdout: NAMES.map((x) => `${x}-${this.versions[x]} noarch {flux} (GPL) [installed]\n`).join('') }
      ];
    }
    return [0, {}];
  }
}

type Rpc = { id: number; params: [string, string, string, Record<string, unknown>] };

function fleet(gwPassword = 'pw', apPassword = 'pw', apReports = () => '') {
  const gw = new Box(gwPassword);
  const ap = new Box(apPassword);
  const answer = (box: Box, r: Rpc) => ({ jsonrpc: '2.0', id: r.id, result: box.call(...r.params) });
  const router = createMockRouter({});
  const mockFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
    const one = (r: Rpc) => {
      const [sid, object, method, p] = r.params;
      if (object === 'flux.ap' && method === 'call') {
        if (!gw.sessions.has(sid)) return { jsonrpc: '2.0', id: r.id, result: [6] };
        const body = p.body as Rpc | Rpc[];
        const response = Array.isArray(body) ? body.map((b) => answer(ap, b)) : answer(ap, body);
        return { jsonrpc: '2.0', id: r.id, result: [0, { ok: true, scheme: 'https', response }] };
      }
      if (object === 'flux.mesh' && method === 'nodes' && gw.sessions.has(sid)) {
        const node = { ip: AP, name: 'attic', role: 'agent', mode: 'adopt', flux_version: apReports() };
        return { jsonrpc: '2.0', id: r.id, result: [0, { nodes: [node] }] };
      }
      return answer(gw, r);
    };
    const body = JSON.parse(init.body) as Rpc | Rpc[];
    const reply = Array.isArray(body) ? body.map(one) : one(body);
    return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  resetAllBeaconSessions();
  localStorage.removeItem(CACHE);
  return {
    gw,
    ap,
    async done() {
      await logout().catch(() => {});
      reloginRequired.set(false);
      resetAllBeaconSessions();
      localStorage.removeItem(CACHE);
      localStorage.removeItem('flux-update-check-v1');
      globalThis.fetch = mockFetch;
      router.restore();
    }
  };
}

const TARGETS = [
  { ip: '192.168.1.1', name: 'gateway', role: 'gateway' as const },
  { ip: AP, name: 'attic', role: 'adopt' as const }
];

test('both routers update although flux-mesh drops the session on each of them', async () => {
  const f = fleet();
  try {
    await login('root', 'pw');
    await signInAllBeacons([AP], 'root', 'pw');
    const res = await applyFleetUpdates(TARGETS);
    assert.deepEqual(res, { beaconSucceeded: [AP], beaconFailed: [], gatewayUpdated: true, gatewayError: undefined });
    assert.deepEqual(
      [f.ap.versions, f.gw.versions].map((v) => Object.values(v)),
      Array(2).fill(Array(3).fill('0.3.1-r1'))
    );
    assert.deepEqual([...f.ap.added].sort(), NAMES, 'each package installed once');
    const st = await refreshFleetUpdateChecks();
    assert.equal(
      st.routers.find((r) => r.ip === AP)?.hasUpdate,
      false,
      'the AP reads "Up to date" without a forced check'
    );
  } finally {
    await f.done();
  }
});

test('an AP with its own password is signed in again after the restart, so its update finishes too', async () => {
  const f = fleet('pw', 'other');
  try {
    await login('root', 'pw');
    await signInAllBeacons([AP], 'root', 'other');
    const res = await applyFleetUpdates(TARGETS);
    assert.deepEqual([res.beaconSucceeded, res.beaconFailed, res.gatewayUpdated], [[AP], [], true]);
  } finally {
    await f.done();
  }
});

test('an AP whose password changed meanwhile: says it was signed out, holds the Gateway and forgets the old check', async () => {
  const f = fleet('pw', 'other');
  try {
    await login('root', 'pw');
    await signInAllBeacons([AP], 'root', 'other');
    await refreshFleetUpdateChecks();
    assert.ok(JSON.parse(localStorage.getItem(CACHE) ?? '{}')[AP], 'a check was saved');
    f.ap.password = 'changed'; // the remembered one no longer works
    const res = await applyFleetUpdates(TARGETS);
    assert.match(res.beaconFailed[0]?.error ?? '', /signed Flux out while flux-mesh was updating/);
    assert.equal(res.gatewayUpdated, false);
    assert.equal(getBeaconAuthState(AP).authenticated, false);
    assert.equal(JSON.parse(localStorage.getItem(CACHE) ?? '{}')[AP], undefined);
  } finally {
    await f.done();
  }
});

test('the Gateway alone without a remembered password says it was signed out, not that the update failed', async () => {
  const f = fleet();
  try {
    await login('root', 'pw');
    const { setSession, getSession } = await import('../src/lib/ubus');
    const sid = getSession();
    await logout();
    f.gw.sessions.add(sid);
    setSession(sid); // a page reload: the session is kept, the password is not
    const check = {
      pm: 'apk' as const,
      feed: true,
      installed: [],
      problem: '',
      items: [{ name: 'flux-mesh', from: '0.3.0-r1', to: '0.3.1-r1' }]
    };
    await assert.rejects(applyUpdate(check), (e: Error) => !/did not update/.test(e.message));
  } finally {
    await f.done();
  }
});

test('a saved check is dropped once the AP itself reports a newer Flux', async () => {
  let reports = '0.3.0-r1';
  const f = fleet('pw', 'pw', () => reports);
  try {
    await login('root', 'pw');
    await signInAllBeacons([AP], 'root', 'pw');
    const row = async () => (await refreshFleetUpdateChecks()).routers.find((r) => r.ip === AP);
    assert.equal((await row())?.hasUpdate, true);
    for (const n of NAMES) f.ap.versions[n] = '0.3.1-r1'; // updated over SSH or from its own page
    assert.equal((await row())?.hasUpdate, true, 'still the saved check: nothing says it changed');
    reports = '0.3.1-r1';
    assert.equal((await row())?.hasUpdate, false);
  } finally {
    await f.done();
  }
});

test('flux-mesh reloads rpcd after an install (a restart drops every sign-in)', () => {
  const s = readFileSync('openwrt/files-mesh/etc/uci-defaults/92-flux-mesh', 'utf8');
  assert.match(s, /\/etc\/init\.d\/rpcd reload/);
  assert.doesNotMatch(s, /rpcd restart/);
});

// User bug 2026-12-27: a new release was out; Check for updates on the Gateway showed it for the Gateway and the
// one before for the access point.
async function afterNewRelease(
  run: (f: ReturnType<typeof fleet>, row: (force?: boolean) => Promise<Row>) => Promise<void>
) {
  const f = fleet('pw', 'other', () => '0.3.0-r1');
  const row = async (force = false) =>
    (await refreshFleetUpdateChecks({ forceRefresh: force })).routers.find((r) => r.ip === AP)!;
  try {
    await login('root', 'pw');
    await signInAllBeacons([AP], 'root', 'other');
    assert.equal((await row(true)).availableVersion, '0.3.1-r1');
    await new Promise((r) => setTimeout(r, 5)); // the next check is later
    f.gw.feed = f.ap.feed = '0.3.2-r1';
    await run(f, row);
  } finally {
    await f.done();
  }
}
type Row = Awaited<ReturnType<typeof refreshFleetUpdateChecks>>['routers'][number];

test('a new release: the check asks the access point again', () =>
  afterNewRelease(async (_f, row) => {
    assert.equal((await row(true)).availableVersion, '0.3.2-r1');
  }));

test('a new release, the access point not signed in: the new version, and that it needs a sign-in', () =>
  afterNewRelease(async (_f, row) => {
    resetAllBeaconSessions();
    const r = await row(true);
    assert.deepEqual([r.availableVersion, r.hasUpdate, r.mdnsHint, r.authenticated], ['0.3.2-r1', true, true, false]);
  }));

test('a new release, the access point does not answer: says so instead of showing the old answer as new', () =>
  afterNewRelease(async (f, row) => {
    f.ap.broken = true;
    const r = await row(true);
    assert.equal(r.availableVersion, '0.3.2-r1');
    assert.notEqual(r.problem, '');
  }));

test('a new release found by the Gateway alone: the access point is asked too, once', () =>
  afterNewRelease(async (_f, row) => {
    const { refreshFluxUpdateCheck } = await import('../src/lib/update');
    await refreshFluxUpdateCheck({ skipFleetSync: true });
    const first = await row();
    assert.deepEqual([first.availableVersion, first.mdnsHint], ['0.3.2-r1', false]);
    const at = first.checkedAt;
    await new Promise((r) => setTimeout(r, 5));
    assert.equal((await row()).checkedAt, at, 'not on every refresh');
  }));

test('an older check that finishes late does not overwrite the newer one', () =>
  afterNewRelease(async (_f, row) => {
    const { fleetUpdateState } = await import('../src/lib/update');
    const { get } = await import('svelte/store');
    const real = globalThis.fetch;
    let slow = true;
    globalThis.fetch = (async (u: string, i: { body: string }) => {
      const res = await real(u, i);
      if (slow && i.body.includes('"nodes"')) {
        slow = false;
        await new Promise((r) => setTimeout(r, 150));
      }
      return res;
    }) as typeof fetch;
    try {
      const old = row(); // a background refresh, stuck on its first question
      await new Promise((r) => setTimeout(r, 20));
      await row(true);
      await old;
      const shown = get(fleetUpdateState).routers.find((r) => r.ip === AP);
      assert.equal(shown?.availableVersion, '0.3.2-r1');
      assert.match(localStorage.getItem(CACHE) ?? '', /0\.3\.2-r1/);
    } finally {
      globalThis.fetch = real;
    }
  }));
