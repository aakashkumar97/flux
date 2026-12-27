// What the pages say about a router that is not paired (lib/meshPairing.ts). Kept out of the main chunk.
import { get } from 'svelte/store';
import { tr } from './i18n';
import { pairStateOf } from './meshPairing';
import { nodeNameOf } from './nodeNames';
import { toast } from './toast';

/** What an unpaired router needs, in words. */
export function unpairedHint(state: string | undefined): string {
  return state === 'old'
    ? tr('pairing.old', 'Not paired: update Flux on it, then sign in again.')
    : tr('pairing.no', 'Not paired: sign in if you set it up yourself.');
}

/** Signed in, but still not paired: say why, or the page would just go on asking for a sign-in. */
export function explainUnpaired(ip: string): void {
  toast(`${get(nodeNameOf)(ip, ip)}: ${unpairedHint(pairStateOf(ip))}`, 'error');
}
