// Pairing (U-PAIR, S-11): nothing goes by itself to a router that did not prove it belongs to this Gateway, and a
// sign-in the person makes pairs it. The router side runs on real OpenWrt in scripts/test/pair-checks.sh.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { get } from 'svelte/store';
import { createMockRouter } from './helpers/mockRouter';
import { mockCall } from '../src/lib/mockUbus';
import { login, logout } from '../src/lib/ubus';
import {
  autoAuthenticateBeacons,
  getBeaconClient,
  getBeaconAuthState,
  invalidateBeaconSession,
  mayReceive,
  resetAllBeaconSessions,
  signInBeacon
} from '../src/lib/beaconSession';
import { signInToAps, startsTicked, type SignInTarget } from '../src/lib/apSignIn';
import { nodeStatuses, nodesSignature } from '../src/lib/beaconsView';
import { isUnpaired, notePairing, pairStateOf } from '../src/lib/meshPairing';
import { syncSingleAdoptedBeacon } from '../src/lib/meshSync';
import { meshTargets } from '../src/lib/meshTargets';
import { toasts } from '../src/lib/toast';

const A = '192.168.1.2';
const GW = 'gw-pass-1234!';

interface Net {
  /** What `flux.mesh nodes` says about the access point; undefined = an older flux-mesh. */
  paired: string | undefined;
  /** Whether the Gateway manages to pair it. */
  works: boolean;
  asked: Record<string, unknown>[];
  /** object.method of everything that went to the access point. */
  sent: string[];
}

async function net(start: Partial<Net>, run: (n: Net) => Promise<void>) {
  const n: Net = { paired: 'no', works: true, asked: [], sent: [], ...start };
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
        nodes: [{ ip: A, name: 'ap', role: 'agent', mode: 'adopt', ...(n.paired ? { paired: n.paired } : {}) }]
      }),
      'flux.mesh.pair_node': (p: Record<string, unknown>) => {
        n.asked.push(p);
        if (!n.works) return { ok: false, error: 'not_proven' };
        n.paired = 'yes';
        return { ok: true };
      },
      'flux.ap.call': (p: { body?: { params?: [string, string, string] } }) => {
        const [, object, method] = p.body?.params ?? [];
        n.sent.push(`${object}.${method}`);
        return mockCall('flux.ap', 'call', p as Record<string, unknown>);
      }
    }
  });
  resetAllBeaconSessions();
  toasts.set([]);
  try {
    await login('root', GW);
    await run(n);
  } finally {
    await logout().catch(() => {});
    resetAllBeaconSessions();
    router.restore();
  }
}

test('signing in to an unpaired access point pairs it, with its own session and without a key in the browser', () =>
  net({}, async (n) => {
    assert.equal((await meshTargets())[0]?.unpaired, true);
    await signInBeacon(A, 'root', 'its-own');
    assert.equal(n.asked.length, 1);
    assert.deepEqual(Object.keys(n.asked[0] ?? {}).sort(), ['allow_http', 'ip', 'session']);
    assert.equal(pairStateOf(A), 'yes');
    const [t] = await meshTargets();
    assert.equal(t?.signedIn, true);
    assert.equal(t?.unpaired, undefined);
  }));

test('an unpaired router never gets a password by itself, even one that was trusted in this tab', () =>
  net({ paired: 'yes' }, async (n) => {
    await meshTargets();
    await signInBeacon(A, 'root', GW);
    invalidateBeaconSession(A);
    n.paired = 'no'; // another router answers there now
    await meshTargets();
    const before = n.sent.length;
    await autoAuthenticateBeacons([A], true);
    assert.equal(n.sent.length, before);
    assert.equal(getBeaconAuthState(A).authenticated, false);
  }));

test('no Wi-Fi settings for a router that is signed in but could not be paired', () =>
  net({ works: false }, async (n) => {
    await meshTargets();
    await signInBeacon(A, 'root', 'x');
    assert.equal(getBeaconAuthState(A).authenticated, true);
    assert.equal(mayReceive(A), false);
    const res = await syncSingleAdoptedBeacon(A);
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /^Not paired/);
    assert.ok(!n.sent.includes('flux.mesh.sync_wifi'));
    assert.equal((await meshTargets())[0]?.signedIn, false);
    assert.equal(n.asked.length, 1, 'asked once per sign-in, not on every refresh');
  }));

test('an older Flux on the access point: signed in by hand, nothing sent, and the page says what to do', () =>
  net({ paired: 'old' }, async (n) => {
    await meshTargets();
    await signInBeacon(A, 'root', 'x');
    assert.equal(n.asked.length, 0, 'it cannot be paired yet');
    assert.equal((await signInToAps([A])).outcome, 'done');
    for (let i = 0; i < 100 && !get(toasts).length; i++) await new Promise((r) => setTimeout(r, 5));
    assert.match(get(toasts).at(-1)?.msg ?? '', /update Flux/);
    assert.equal((await syncSingleAdoptedBeacon(A)).ok, false);
  }));

test('a Gateway whose flux-mesh cannot pair works as before', () =>
  net({ paired: undefined }, async (n) => {
    await meshTargets();
    assert.equal(isUnpaired(A), false);
    await signInBeacon(A, 'root', GW);
    assert.equal(mayReceive(A), true);
    assert.equal(n.asked.length, 0);
  }));

test('already signed in when the Gateway learns to pair: paired without asking again', () =>
  net({ paired: undefined }, async (n) => {
    await signInBeacon(A, 'root', GW);
    n.paired = 'no';
    assert.equal((await meshTargets())[0]?.signedIn, true);
    assert.equal(n.asked.length, 1);
  }));

test('only yes, no and old are taken from the Gateway reply', () => {
  notePairing([{ ip: A, paired: 'no' }]);
  assert.equal(isUnpaired(A), true);
  notePairing([{ ip: A, paired: '<b>' }]);
  assert.equal(pairStateOf(A), undefined, 'anything else counts as "says nothing"');
});

test('not ticked in advance in a list, not shown as in sync, and a change refreshes the list', () => {
  const t: SignInTarget = { ip: A, name: 'ap', kind: 'adopt', known: true };
  assert.equal(startsTicked(t, [t, t]), true);
  assert.equal(startsTicked({ ...t, unpaired: true }, [t, t]), false);
  const ctx = {
    isAgent: false,
    auth: { [A]: { authenticated: true } },
    syncing: '',
    updates: new Map(),
    gwRev: 'r1',
    outIps: []
  };
  const node = { ip: A, role: 'agent', mode: 'adopt', profile_rev: 'r1', online: true };
  assert.deepEqual(
    nodeStatuses({ ...node, paired: 'yes' }, ctx).map((s) => s.label),
    ['Online', 'In sync']
  );
  assert.deepEqual(
    nodeStatuses({ ...node, paired: 'no' }, ctx).map((s) => s.label),
    ['Online', 'Not paired']
  );
  assert.notEqual(nodesSignature([{ ...node, paired: 'no' }]), nodesSignature([{ ...node, paired: 'yes' }]));
});

test('the router side: keys never on a command line, helper shipped, writing calls need an admin', () => {
  const mesh = readFileSync('openwrt/files-mesh/usr/libexec/rpcd/flux.mesh', 'utf8');
  assert.ok(!/_pair accept [^|;&)]/.test(mesh), 'the key goes in on stdin');
  assert.match(readFileSync('openwrt/Makefile', 'utf8'), /mesh-pair\.uc \$\(1\)\/usr\/libexec\/flux\/mesh-pair\.uc/);
  const acl = JSON.parse(readFileSync('openwrt/files/usr/share/rpcd/acl.d/flux.json', 'utf8')) as Record<
    string,
    { read?: { ubus?: Record<string, string[]> }; write?: { ubus?: Record<string, string[]> } }
  >;
  for (const m of ['pair_node', 'set_pair_key']) {
    assert.ok(acl.flux?.write?.ubus?.['flux.mesh']?.includes(m));
    for (const role of Object.values(acl)) assert.ok(!role.read?.ubus?.['flux.mesh']?.includes(m));
  }
});

test('a router without proof is only talked to after a sign-in by hand, and never once it is paired (S-12)', () =>
  net({ works: false }, async (n) => {
    const allowed: unknown[] = [];
    const relay = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      for (const m of String(init?.body).matchAll(
        /"flux\.ap","call",(\{.*?"allow_http":[a-z]+(,"allow_unproven":true)?\})/g
      ))
        allowed.push(!!m[2]);
      return relay(url, init);
    };
    try {
      await meshTargets();
      await signInBeacon(A, 'root', 'x');
      assert.deepEqual([...new Set(allowed)], [false], 'not by itself');
      invalidateBeaconSession(A);
      allowed.length = 0;
      await signInBeacon(A, 'root', 'x', true);
      assert.deepEqual([...new Set(allowed)], [true], 'the person chose it');
      invalidateBeaconSession(A);
      n.works = true;
      await signInBeacon(A, 'root', 'x', true);
      assert.equal(pairStateOf(A), 'yes');
      allowed.length = 0;
      n.paired = 'no'; // somebody at its address holds the proof back
      await meshTargets();
      await getBeaconClient(A)
        .call('system', 'board', {})
        .catch(() => {});
      assert.deepEqual([...new Set(allowed)], [false], 'the earlier choice does not count any more');
    } finally {
      globalThis.fetch = relay;
    }
  }));
