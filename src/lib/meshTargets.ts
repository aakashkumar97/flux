// The other routers this Gateway manages (U-SCHED-AP, U-PKG-UPDATES): Adopted and Monitored APs from
// `flux.mesh nodes`, with whether this browser holds a session for each. Empty without flux-mesh.
import { defaultUbusClient, type UbusClient } from './ubus';
import { mayReceive, pairSignedIn } from './beaconSession';
import { isUnpaired, notePairing } from './meshPairing';
import { isNotPresent } from './errors';
import { MeshNodes, callChecked } from './schemas';

export interface MeshTarget {
  ip: string;
  name: string;
  kind: 'adopt' | 'mon';
  /** Signed in and paired: settings and copies may be sent to it. */
  signedIn: boolean;
  /** It did not prove that it belongs to this Gateway: only the person may sign in to it. */
  unpaired?: boolean;
  /** LAN MAC from `flux.mesh nodes` (the Gateway's neighbour table); '' while unknown. */
  mac?: string;
}

/**
 * Adopted and Monitored APs of this Gateway, from `flux.mesh nodes` (same rule as the Wi-Fi sync).
 * Throws when the list could not be read (a router busy scanning answers late): "no access points" would
 * then be wrong, and a setting meant for all of them would silently miss them.
 */
export async function meshTargets(client: UbusClient = defaultUbusClient): Promise<MeshTarget[]> {
  const res = await callChecked(MeshNodes, 'flux.mesh', 'nodes', { refresh: false }, { retries: 1 }, client).catch(
    (e: unknown) => {
      if (isNotPresent(e)) return { nodes: [] };
      throw e;
    }
  );
  notePairing(res.nodes);
  await pairSignedIn(res.nodes.map((n) => String(n.ip || '')));
  const out: MeshTarget[] = [];
  for (const n of res.nodes) {
    const ip = String(n.ip || '').trim();
    if (!ip || n.self || n.role === 'controller' || n.role === 'standalone') continue;
    out.push({
      ip,
      name: String(n.name || n.hostname || ip),
      kind: n.mode === 'monitor' ? 'mon' : 'adopt',
      signedIn: mayReceive(ip),
      ...(isUnpaired(ip) ? { unpaired: true } : {}),
      mac: String(n.mac || '')
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
