<script lang="ts">
  import { tr } from '../../lib/i18n';
  // Physical Ports: which port carries which segment, VLAN mode, and ports left without a network.
  import type { SegmentsSnapshot } from '../../lib/segments';
  import { session } from '../../lib/stores';
  import { orphanPortsText, portModeLabel } from '../../lib/segmentsView';
  import SegmentPortMap from '../SegmentPortMap.svelte';
  import Notice from '../Notice.svelte';

  interface Props {
    snap: SegmentsSnapshot;
    orphanPorts: string[];
    returningPorts: boolean;
    canDisableVlanMode: boolean;
    onReturnPorts: () => void;
    onDisableVlan: () => void;
  }
  let { snap, orphanPorts, returningPorts, canDisableVlanMode, onReturnPorts, onDisableVlan }: Props = $props();
</script>

<div class="panel">
  <div class="panel-h">
    <h2>{tr('common.physicalPorts', 'Physical Ports')}</h2>
    <div class="seg-port-head-r">
      <span
        class="seg-pill"
        class:good={!snap.inventory.needsVlanMigration}
        class:warn={snap.inventory.needsVlanMigration}
      >
        {portModeLabel(snap.inventory, snap.mgmtVlanId)}
      </span>
      {#if canDisableVlanMode}
        <button type="button" class="btn sm" disabled={$session.readOnly} onclick={onDisableVlan}>
          {snap.inventory.needsVlanMigration
            ? `Reset to ${snap.inventory.bridgeDevice}`
            : tr('segments.disableVlanMode', 'Disable VLAN Mode')}
        </button>
      {/if}
    </div>
  </div>
  <div class="panel-b u-p-14-20">
    {#if orphanPorts.length}
      <Notice role="alert">
        <b>{orphanPortsText(orphanPorts)}</b>
        {tr('segments.devicesPluggedInThereGet', 'Devices plugged in there get no connection.')}
        {#snippet action()}
          {#if !$session.readOnly}
            <button type="button" class="btn sm" disabled={returningPorts} onclick={onReturnPorts}>
              {returningPorts ? tr('common.applying', 'Applying…') : tr('segments.returnToMainLan', 'Return to Main LAN')}
            </button>
          {/if}
        {/snippet}
      </Notice>
    {/if}
    <SegmentPortMap
      mode="matrix"
      inventory={snap.inventory}
      segments={snap.segments}
      portStates={snap.portStates}
      mgmtVlanId={snap.mgmtVlanId}
      mgmtUntaggedPorts={snap.mgmtUntaggedPorts}
    />
  </div>
</div>

<style>
  .seg-port-head-r {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
</style>
