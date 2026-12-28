<script lang="ts">
  // The one notice that a page needs a sign-in to access points (user decision 2026-12-28): the same card and button
  // everywhere; only the sentence that says why (children) differs per page. Shows nothing when all are signed in.
  import type { Snippet } from 'svelte';
  import { tr } from '../lib/i18n';
  import { nodeNameOf } from '../lib/nodeNames';
  import { session } from '../lib/stores';
  import ApSignInButton from './ApSignInButton.svelte';
  import Notice from './Notice.svelte';

  interface Props {
    nodes: { ip: string; name?: string | undefined }[];
    disabled?: boolean;
    onSignedIn: () => unknown;
    children: Snippet;
  }
  let { nodes, disabled = false, onSignedIn, children }: Props = $props();
  const names = $derived(nodes.map((n) => $nodeNameOf(n.ip, n.name || n.ip)));
</script>

{#if nodes.length}
  <div class="ap-note">
    <Notice>
      {tr('apSignIn.notSignedInTo', 'Not signed in to')} <b>{names.join(', ')}</b>. {@render children()}
      {#snippet action()}
        {#if !$session.readOnly}
          <ApSignInButton
            ips={nodes.map((n) => n.ip)}
            name={names.length === 1 ? (names[0] ?? '') : ''}
            {disabled}
            {onSignedIn}
          />
        {/if}
      {/snippet}
    </Notice>
  </div>
{/if}

<style>
  .ap-note {
    margin: 0 0 14px;
  }
  .ap-note:last-child {
    margin-bottom: 0;
  }
</style>
