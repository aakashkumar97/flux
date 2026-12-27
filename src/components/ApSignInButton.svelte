<script lang="ts">
  // The one "Sign in" button for access points: one router, or all that need it. The page stays where it is.
  import { signInToAps } from '../lib/apSignIn';
  import { tr } from '../lib/i18n';

  interface Props {
    ips: string[];
    /** The router's name, for a button in its own row. */
    name?: string;
    disabled?: boolean;
    primary?: boolean;
    onSignedIn: () => unknown;
  }
  let { ips, name = '', disabled = false, primary = false, onSignedIn }: Props = $props();
  let busy = $state(false);

  async function signIn() {
    busy = true;
    try {
      const res = await signInToAps(ips);
      if (res.signedIn.length) await onSignedIn();
    } finally {
      busy = false;
    }
  }
</script>

<button
  class="btn sm"
  class:primary
  type="button"
  disabled={disabled || busy}
  onclick={signIn}
  aria-label={name ? tr('apSignIn.label', 'Sign in to {name}', { name }) : undefined}
>
  {ips.length > 1
    ? tr('apSignIn.all', 'Sign in to all ({count})', { count: ips.length })
    : tr('common.signIn', 'Sign in')}
</button>
