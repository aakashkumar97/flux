// Pairing (U-PAIR): the Gateway counts a router as one of its access points only when it proves the key it got when
// it joined (openwrt/files-mesh/usr/libexec/flux/mesh-pair.uc). This module remembers what `flux.mesh nodes` said,
// so nothing is sent to an unpaired router by itself, and asks the Gateway to pair one the person signed in to.
import { TIMEOUT_MS } from './defaults';
import { call } from './ubus';

/** no: it could prove a key but has none that counts · old: its Flux cannot pair yet. */
export type PairState = 'yes' | 'no' | 'old';

const states = new Map<string, PairState>();

/** Take over what a `flux.mesh nodes` reply says. A Gateway with an older flux-mesh says nothing about pairing. */
export function notePairing(nodes: { ip?: string | undefined; paired?: string | undefined }[]): void {
  for (const n of nodes) {
    const ip = n.ip ?? '';
    states.delete(ip);
    if (/^(yes|no|old)$/.test(n.paired ?? '')) states.set(ip, n.paired as PairState);
  }
}

export const pairStateOf = (ip: string): PairState | undefined => states.get(ip);

/** Nothing may be sent to this router without the person choosing it. */
export function isUnpaired(ip: string): boolean {
  return (pairStateOf(ip) ?? 'yes') !== 'yes';
}

export function forgetPairing(): void {
  states.clear();
}

/**
 * Give an unpaired access point its key, over the session the person opened on it. The Gateway makes the key and
 * checks the proof; the browser never sees it. pairStateOf() tells whether it worked.
 */
export async function pairRouter(ip: string, session: string, allowHttp: boolean): Promise<void> {
  const req = { ip, session, allow_http: allowHttp };
  const res = await call<{ ok?: boolean }>('flux.mesh', 'pair_node', req, {
    retries: 0,
    timeoutMs: TIMEOUT_MS.meshAction
  }).catch(() => null);
  if (res?.ok) states.set(ip, 'yes');
}
