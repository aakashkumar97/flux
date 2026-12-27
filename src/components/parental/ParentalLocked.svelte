<script lang="ts">
  import { tr } from '../../lib/i18n';
  // Beacons this browser is not signed in to: devices they route themselves are missing from the list.
  import type { FleetBeaconNode } from '../../lib/fleet';
  import { nodeNameOf } from '../../lib/nodeNames';
  import { session } from '../../lib/stores';
  import ApSignInButton from '../ApSignInButton.svelte';
  import LimitsNote from '../LimitsNote.svelte';

  interface Props {
    nodes: FleetBeaconNode[];
    busy: boolean;
    onSignedIn: () => unknown;
  }
  let { nodes, busy, onSignedIn }: Props = $props();
</script>

{#if nodes.length}
  <div class="u-mb-14">
    <LimitsNote warn flush>
      {tr('parentalControls.notSignedInTo', 'Not signed in to')}
      <b>{nodes.map((n) => $nodeNameOf(n.ip, n.name)).join(', ')}</b>{tr(
        'parentalControls.devicesOnTheirNetworks',
        '. Devices on a network of their own there, and limits kept there, are not shown until you sign in.'
      )}
      {#snippet action()}
        {#if !$session.readOnly}
          <ApSignInButton
            ips={nodes.map((n) => n.ip)}
            name={nodes.length === 1 && nodes[0] ? $nodeNameOf(nodes[0].ip, nodes[0].name) : ''}
            disabled={busy}
            {onSignedIn}
          />
        {/if}
      {/snippet}
    </LimitsNote>
  </div>
{/if}
