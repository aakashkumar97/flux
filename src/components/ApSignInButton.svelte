<script lang="ts">
  // The "Sign in" button inside ApSignInNote: one router, or all that need it. Pages use the note, not this button.
  import { signInToAps } from '../lib/apSignIn';
  import { tr } from '../lib/i18n';

  interface Props {
    ips: string[];
    /** The router's name, when it is only one. */
    name?: string;
    disabled?: boolean;
    onSignedIn: () => unknown;
  }
  let { ips, name = '', disabled = false, onSignedIn }: Props = $props();
  let busy = $state(false);

  async function signIn() {
    busy = true;
    const done = onSignedIn; // the note may be gone when the window closes
    try {
      const res = await signInToAps(ips);
      if (res.signedIn.length) await done();
    } finally {
      busy = false;
    }
  }
</script>

<button
  class="btn sm"
  type="button"
  disabled={disabled || busy}
  onclick={signIn}
  aria-label={name ? tr('apSignIn.label', 'Sign in to {name}', { name }) : undefined}
>
  {ips.length > 1
    ? tr('apSignIn.all', 'Sign in to all ({count})', { count: ips.length })
    : tr('common.signIn', 'Sign in')}
</button>
