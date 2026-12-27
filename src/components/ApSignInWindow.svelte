<script lang="ts">
  // The sign-in window for access points, on top of whatever page asked for it (lib/apSignIn.ts).
  import { signInRequest, type SignInRequest } from '../lib/apSignIn';
  import { getBeaconAuthState } from '../lib/beaconSession';
  import { tr } from '../lib/i18n';
  import { toast } from '../lib/toast';
  import ApSignInForm from './ApSignInForm.svelte';
  import Modal from './Modal.svelte';

  let form = $state<ReturnType<typeof ApSignInForm>>();
  let busy = $state(false);

  function done(r: SignInRequest) {
    const names = r.targets.filter((t) => getBeaconAuthState(t.ip).authenticated).map((t) => t.name);
    toast(tr('apSignIn.done', 'Signed in to {names}.', { names: names.join(', ') }), 'success');
    // Those left unticked on purpose stay signed out.
    r.finish('done');
  }
</script>

{#if $signInRequest}
  {@const r = $signInRequest}
  <Modal
    open
    title={r.targets.length === 1
      ? tr('apSignIn.label', 'Sign in to {name}', { name: r.targets[0]?.name ?? '' })
      : tr('apSignIn.title', 'Sign in to access points')}
    {busy}
    onCancel={() => r.finish('cancel')}
    onConfirm={() => form?.submit()}
  >
    {#key r}
      <ApSignInForm
        bind:this={form}
        bind:busy
        targets={r.targets}
        continueLabel={r.continueLabel}
        skipLabel={r.skipLabel}
        onDone={() => done(r)}
        onCancel={() => r.finish('cancel')}
        onSkip={() => r.finish('skip')}
      />
    {/key}
    {#snippet actions()}{/snippet}
  </Modal>
{/if}
