// The one way to sign in to access points (user decision 2026-12-27). Every page calls signInToAps(): routers this tab
// remembers are signed in at once; for the rest the sign-in window opens on top of the page (ApSignInWindow in Shell).
import { get, writable } from 'svelte/store';
import { autoAuthenticateBeacons, getBeaconAuthState, pairSignedIn, setBeaconHttpAllowed, signInAllBeacons } from './beaconSession';
import { tr } from './i18n';
import { isKnownAp, noteKnownAp } from './knownAps';
import { isUnpaired } from './meshPairing';
import { meshTargets } from './meshTargets';
import { nodeNameOf } from './nodeNames';
import { registerLogoutHook } from './ubus';

export interface SignInTarget {
  ip: string;
  name: string;
  /** 'other': not in the list of this network's access points (an address typed by the person). */
  kind: 'adopt' | 'mon' | 'other';
  /** This browser signed in to it before. */
  known: boolean;
  /** It has not proved that it belongs to this Gateway (lib/meshPairing.ts). */
  unpaired?: boolean;
  mac?: string;
}

export interface SignInOptions {
  /** For an action that goes on afterwards: the main button's text, and the text of "go on without them". */
  continueLabel?: string;
  skipLabel?: string;
}

export interface SignInResult {
  outcome: 'done' | 'skip' | 'cancel';
  signedIn: string[];
}

export interface SignInRequest extends SignInOptions {
  targets: SignInTarget[];
  finish: (outcome: SignInResult['outcome']) => void;
}

export const signInRequest = writable<SignInRequest | null>(null);

/** Names, kinds and "seen before" of these addresses. The list being unreadable does not stop a sign-in. */
export async function describeTargets(ips: string[]): Promise<SignInTarget[]> {
  const list = await meshTargets().catch(() => []);
  const nameOf = get(nodeNameOf);
  return ips.map((ip) => {
    const t = list.find((x) => x.ip === ip);
    return {
      ip,
      name: nameOf(ip, t?.name ?? ip),
      kind: t?.kind ?? 'other',
      known: isKnownAp(t?.mac),
      ...(t?.unpaired ? { unpaired: true } : {}),
      ...(t?.mac ? { mac: t.mac } : {})
    };
  });
}

/** Ticked in advance: the one router the person chose, or Adopted APs this browser knows. */
export const startsTicked = (t: SignInTarget, all: SignInTarget[]): boolean =>
  all.length === 1 || (t.kind === 'adopt' && t.known && !t.unpaired);

/** The Gateway password comes first where an Adopted AP is concerned; others have their own. */
export const startsWithGatewayPassword = (all: SignInTarget[]): boolean => all.some((t) => t.kind === 'adopt');

export type RowProblem = 'password' | 'http' | 'other';
export interface RowResult {
  ok: boolean;
  problem?: RowProblem;
  error?: string;
}

/** Try one router. A refused password, missing HTTPS and "not reachable" need different answers from the person. */
export async function trySignIn(t: SignInTarget, username: string, password: string): Promise<RowResult> {
  const res = await signInAllBeacons([t.ip], username, password);
  if (res.succeeded.length) {
    noteKnownAp(t.mac);
    return { ok: true };
  }
  const state = getBeaconAuthState(t.ip);
  const problem: RowProblem = state.badPassword ? 'password' : state.httpsRequired ? 'http' : 'other';
  return { ok: false, problem, error: res.failed[0]?.error || tr('apSignIn.failed', 'Sign-in failed.') };
}

/** Plain HTTP for this router only, until the tab is closed or the person logs out. */
export const allowHttpFor = (ip: string): void => setBeaconHttpAllowed(ip, true);

function explainUnpaired(ips: string[]): void {
  const ip = ips.find((x) => isIn(x) && isUnpaired(x));
  if (ip) void import('./pairingText').then((m) => m.explainUnpaired(ip), () => {});
}

const isIn = (ip: string): boolean => getBeaconAuthState(ip).authenticated;

/**
 * Sign in to these access points. Resolves when all are signed in, or the person skipped or cancelled.
 * `signedIn` always lists those that are signed in now, so a page can reload what it may read.
 */
export async function signInToAps(ips: string[], opts: SignInOptions = {}): Promise<SignInResult> {
  const wanted = [...new Set(ips.map((ip) => ip.trim()).filter(Boolean))];
  await autoAuthenticateBeacons(wanted, true).catch(() => {});
  const missing = wanted.filter((ip) => !isIn(ip));
  await pairSignedIn(wanted);
  if (!missing.length) {
    explainUnpaired(wanted);
    return { outcome: 'done', signedIn: wanted };
  }
  const targets = await describeTargets(missing);
  get(signInRequest)?.finish('cancel'); // one window at a time
  return new Promise((resolve) => {
    const request: SignInRequest = {
      ...opts,
      targets,
      finish: (outcome) => {
        signInRequest.update((r) => (r === request ? null : r));
        explainUnpaired(wanted);
        resolve({ outcome, signedIn: wanted.filter(isIn) });
      }
    };
    signInRequest.set(request);
  });
}

/** One access point: is it signed in now? */
export async function signInToAp(ip: string): Promise<boolean> {
  await signInToAps([ip]);
  return isIn(ip.trim());
}

registerLogoutHook(() => get(signInRequest)?.finish('cancel'));
