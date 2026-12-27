// Packet steering: which CPU cores handle network traffic (/etc/init.d/packet_steering, network.globals).
// VERIFIED in the openwrt-25.12 source:
//   packet-steering.uc: 0 = off, 2 = all cores, anything else (also not set) = one core per device; needs 2+ cores.
//   A few models (bcm4908, bcm53xx) have their own script instead, where only 1 is on. So Automatic writes 1.
import { applyWithVerifiedConfirm } from './confirm';
import { isDenied, isNotPresent } from './errors';
import { tr } from './i18n';
import { FileStat, callChecked, getUciConfig, readFileText, type UciSection } from './schemas';
import { findExternalUciChanges, uciAdd, uciRevert, uciSet } from './ubus';

export type SteeringMode = 'auto' | 'all' | 'off';
export interface SteeringState {
  cores: number;
  /** What the router does now; 'off' with one core, whatever is saved. */
  mode: SteeringMode;
  /** The choices this router has; empty with one core. */
  choices: SteeringMode[];
}

export const PLATFORM_SCRIPT = '/usr/libexec/platform/packet-steering.sh';
const VALUE: Record<SteeringMode, string> = { auto: '1', all: '2', off: '0' };

/** Number of CPU cores in /proc/stat (lines cpu0, cpu1, ...); 0 = not readable. */
export function countCores(stat: string): number {
  return stat.match(/^cpu\d+ /gm)?.length ?? 0;
}

export function steeringMode(value: string, ownScript: boolean): SteeringMode {
  if (ownScript) return value === '1' ? 'auto' : 'off';
  return value === '0' ? 'off' : value === '2' ? 'all' : 'auto';
}

/** The section OpenWrt reads: the first one of type globals, whatever its name. */
async function globalsSection(): Promise<[string, UciSection] | undefined> {
  return Object.entries(await getUciConfig('network')).find(([, s]) => s['.type'] === 'globals');
}

async function hasOwnScript(): Promise<boolean> {
  try {
    await callChecked(FileStat, 'file', 'stat', { path: PLATFORM_SCRIPT });
    return true;
  } catch (e) {
    if (isNotPresent(e)) return false;
    throw e; // not knowing must not offer a choice that turns it off
  }
}

/** null = this login may not see it. Any other failure throws. */
export async function loadSteering(): Promise<SteeringState | null> {
  try {
    const cores = countCores(await readFileText('/proc/stat'));
    if (!cores) throw new Error(tr('steering.noCores', 'The router did not say how many CPU cores it has.'));
    if (cores === 1) return { cores, mode: 'off', choices: [] };
    const [own, globals] = await Promise.all([hasOwnScript(), globalsSection()]);
    const value = globals?.[1].packet_steering;
    return {
      cores,
      mode: steeringMode(typeof value === 'string' ? value : '', own),
      choices: own ? ['auto', 'off'] : ['auto', 'all', 'off']
    };
  } catch (e) {
    if (isDenied(e)) return null;
    throw e;
  }
}

/** Saves and applies with automatic rollback; OpenWrt then sets the cores by itself. Throws when it did not take. */
export async function saveSteering(mode: SteeringMode): Promise<void> {
  const now = await loadSteering();
  if (!now?.choices.includes(mode)) {
    throw new Error(tr('steering.notHere', 'This router does not offer this choice.'));
  }
  if (Object.keys(await findExternalUciChanges(['network'])).length > 0) {
    throw new Error(
      tr('steering.pending', 'Pending LuCI changes exist in /etc/config/network. Review or discard them first.')
    );
  }
  const values = { packet_steering: VALUE[mode] };
  try {
    const globals = await globalsSection();
    if (globals) await uciSet('network', globals[0], values);
    else await uciAdd('network', 'globals', 'globals', values);
  } catch (e) {
    await uciRevert('network').catch(() => {});
    throw e;
  }
  await applyWithVerifiedConfirm({ configs: ['network'] });
  if ((await loadSteering())?.mode !== mode) {
    throw new Error(tr('steering.notKept', 'The router did not keep the setting. Try again.'));
  }
}
