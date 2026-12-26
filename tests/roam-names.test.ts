// U-ROAM-NAME: usteer misses the name of a network that starts late; flux-roam restarts it then. The behaviour is
// tested by scripts/test/roam-names-checks.sh and HIL row RN1; here: it ships, starts at boot and stays harmless.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(p, 'utf8');

test('flux-roam is installed, enabled on install and upgrade, and carried over a firmware upgrade', () => {
  const mk = read('openwrt/Makefile');
  assert.match(mk, /libexec\/flux\/roam-names\.uc/);
  assert.match(mk, /init\.d\/flux-roam/);
  assert.match(read('openwrt/files-mesh/etc/uci-defaults/92-flux-mesh'), /flux-roam enable/);
  assert.match(read('openwrt/files/lib/upgrade/flux.sh'), /\/etc\/init\.d\/flux-roam/);
  assert.match(read('scripts/hil/deploy.sh'), /flux-roam enable/);
});

test('it only restarts usteer, a limited number of times, and changes no settings', () => {
  const src = read('openwrt/files-mesh/usr/libexec/flux/roam-names.uc');
  const commands = [...src.matchAll(/system\(\[([^\]]*)\]/g)].map((m) => m[1]);
  assert.deepEqual(commands, ["'logger', '-t', 'flux-roam', msg", "'/etc/init.d/usteer', 'restart'"]);
  assert.match(src, /length\(restarts\) >= TRIES/);
  assert.doesNotMatch(src, /uci|writefile|popen/);
});
