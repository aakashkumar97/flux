// Erasing the Gateway's secrets from a router that leaves the network (S-13): its Wi-Fi password in every
// saved copy (flux.mesh leave {erase}, on the router) and the shared admin password (here).
import { defaultUbusClient, getVolatileAuthCreds, type UbusClient } from './ubus';
import { MeshActionReply, MeshInfo, callChecked, getUciConfig } from './schemas';
import { TIMEOUT_MS } from './defaults';
import { passwordProblem } from './validate';
import { setPassword } from './system';
import { ADMIN_PASSWORD_MAX } from './adminView';
import { pollUntil } from './poll';
import { tr } from './i18n';

/** Does the leaving router accept the Gateway's admin password? `unknown`: this tab does not have it (reload). */
export type SharedPassword = 'shared' | 'own' | 'unknown';

export async function sharedAdminPassword(client: Pick<UbusClient, 'checkPassword'>): Promise<SharedPassword> {
  const creds = getVolatileAuthCreds();
  if (!creds?.password || creds.username !== 'root') return 'unknown';
  try {
    return (await client.checkPassword('root', creds.password)) ? 'shared' : 'own';
  } catch {
    return 'unknown';
  }
}

/** Why the new admin password cannot be used ('' = fine). Needed only when the Gateway's is in use. */
export function newPasswordProblem(shared: SharedPassword, password: string): string {
  if (shared === 'own' || (shared === 'unknown' && !password)) return '';
  if (!password) return tr('beaconErase.enterNewPassword', 'Enter a new admin password for this router.');
  if (password === getVolatileAuthCreds()?.password) {
    return tr('beaconErase.sameAsGateway', 'This is the Gateway’s password. Choose a different one.');
  }
  return passwordProblem(password, { maxLen: ADMIN_PASSWORD_MAX, label: tr('beaconErase.newAdminPassword', 'New admin password') });
}

/** What the admin chose in the dialog; null = erase nothing. `password` '' = keep the admin password. */
export type EraseChoice = { password: string } | null;

/**
 * Before the router leaves, while it can still be reached: can it erase at all, which Wi-Fi passwords must be
 * gone afterwards, and does the new admin password work? `stop` = the reason to go no further.
 */
export async function prepareErase(
  client: UbusClient,
  label: string,
  opts: { password: string; monitored: boolean }
): Promise<{ stop: string; keys: string[] }> {
  const info = await callChecked(MeshInfo, 'flux.mesh', 'info', {}, { retries: 0 }, client);
  if (info.erase_on_leave !== true) {
    const stop = tr(
      'beaconErase.tooOld',
      'Nothing was changed. {label} runs an older Flux that cannot erase passwords: update Flux on it first, or untick the erase option.',
      { label }
    );
    return { stop, keys: [] };
  }
  const keys = opts.monitored ? [] : await mainWifiKeys(client);
  if (opts.password) await setPassword(opts.password, client);
  return { stop: '', keys };
}

/** The passwords of the main Wi-Fi, as this router's settings have them now. */
export async function mainWifiKeys(client?: UbusClient): Promise<string[]> {
  const w = await getUciConfig('wireless', client);
  return Object.values(w)
    .filter((s) => s['.type'] === 'wifi-iface' && (!s.mode || s.mode === 'ap') && typeof s.key === 'string' && s.key !== '')
    .filter((s) => (Array.isArray(s.network) ? s.network : String(s.network || 'lan').split(/\s+/)).includes('lan'))
    .map((s) => String(s.key));
}

/** Reads the router's Wi-Fi settings again: true = none of `keys` is left, false = some is, null = no answer. */
export async function keysGone(client: UbusClient, keys: string[], budgetMs = 30_000): Promise<boolean | null> {
  let gone: boolean | null = null;
  await pollUntil(async () => {
    const w = await getUciConfig('wireless', client);
    gone = !Object.values(w).some((s) => typeof s.key === 'string' && keys.includes(s.key));
    return true;
  }, budgetMs, 3_000);
  return gone;
}

/**
 * After the router left: `true` = erased, `false` = something is left, `null` = could not be checked.
 * `said` is the router's own answer (undefined when the reply was lost in its network restart).
 */
export async function eraseConfirmed(client: UbusClient, keys: string[], said: boolean | undefined, monitored: boolean): Promise<boolean | null> {
  if (said === false) return false;
  if (monitored) return said === true ? true : null;
  return keysGone(client, keys);
}

/** What to tell the admin about the erase, after the router left. */
export function eraseResult(gone: boolean | null, passwordChanged: boolean): string {
  const pw = passwordChanged ? ` ${tr('beaconErase.passwordChanged', 'Its admin password is the new one.')}` : '';
  if (gone === true) return tr('beaconErase.done', 'This network’s passwords were erased from it.') + pw;
  if (gone === false) {
    return tr('beaconErase.stillThere', 'It still has a Wi-Fi password of this network (for example for its own Wi-Fi uplink). Check its Wi-Fi settings.') + pw;
  }
  return tr('beaconErase.unchecked', 'It did not answer afterwards, so Flux could not check that the passwords are gone. Check its Wi-Fi settings.') + pw;
}

/** Leaving from the router itself (Beacons on an access point, the banner on every page). */
export async function leaveFromHere(opts: { restore: boolean; monitored: boolean; erase: EraseChoice }): Promise<{ restored: boolean | undefined; note: string; erased: string }> {
  const label = tr('beaconErase.thisRouter', 'This router');
  const prep = opts.erase ? await prepareErase(defaultUbusClient, label, { password: opts.erase.password, monitored: opts.monitored }) : null;
  if (prep?.stop) throw new Error(prep.stop);
  const r = await callChecked(
    MeshActionReply,
    'flux.mesh',
    'leave',
    { restore_snapshot: opts.restore, ...(opts.erase ? { erase: true } : {}) },
    { retries: 0, timeoutMs: TIMEOUT_MS.meshAction }
  );
  if (r.ok === false || r.ok === 0) {
    throw new Error(r.message || tr('meshMembershipBanner.theRouterRefusedToLeave', 'The router refused to leave the mesh.'));
  }
  const erased = prep && opts.erase
    ? eraseResult(await eraseConfirmed(defaultUbusClient, prep.keys, r.erased, opts.monitored), Boolean(opts.erase.password))
    : '';
  return { restored: r.restored, note: r.note || '', erased };
}
