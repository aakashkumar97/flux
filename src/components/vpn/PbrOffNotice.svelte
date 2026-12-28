<script lang="ts">
  import { tr } from '../../lib/i18n';
  // HW-47: pbr is installed but its own switch is off (stock config.enabled=0), so no rule takes effect.
  import { session } from '../../lib/stores';
  import { pbrTurnOnMessage } from '../../lib/vpnView';
  import Modal from '../Modal.svelte';
  import Notice from '../Notice.svelte';

  interface Props {
    pbrUplink: string;
    uplinks: string[];
    busy: boolean;
    onTurnOn: () => Promise<void>;
  }
  let { pbrUplink, uplinks, busy, onTurnOn }: Props = $props();
  let asking = $state(false);

  async function confirm() {
    await onTurnOn();
    asking = false;
  }
</script>

<Notice class="u-max-w-780" role="status">
  <b>{tr('pbrOff.title', 'Policy routing is off, so these rules have no effect.')}</b>
  {tr('pbrOff.body', 'pbr is installed but turned off. You can still add and remove rules; they apply once it is on.')}
  {#snippet action()}
    {#if !$session.readOnly}
      <button class="btn sm" type="button" disabled={busy} onclick={() => (asking = true)}>
        {busy ? tr('pbrOff.turningOn', 'Turning on…') : tr('pbrOff.turnOn', 'Turn on policy routing')}
      </button>
    {/if}
  {/snippet}
</Notice>

<Modal
  open={asking}
  title={tr('pbrOff.confirmTitle', 'Turn on policy routing?')}
  message={pbrTurnOnMessage(pbrUplink, uplinks)}
  confirmLabel={tr('pbrOff.turnOnShort', 'Turn on')}
  {busy}
  onCancel={() => (asking = false)}
  onConfirm={() => void confirm()}
/>
