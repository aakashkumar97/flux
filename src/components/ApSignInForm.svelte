<script lang="ts">
  // The one sign-in form for access points: in the sign-in window (any page) and in Beacons > Manage.
  // The person sees which routers get which password; nothing is sent before Sign in is pressed (S-10).
  import { onMount } from 'svelte';
  import {
    allowHttpFor,
    startsTicked,
    startsWithGatewayPassword,
    trySignIn,
    type RowResult,
    type SignInTarget
  } from '../lib/apSignIn';
  import { nodeBadge } from '../lib/fleet';
  import { tr } from '../lib/i18n';
  import { confirmAdminPassword, getVolatileAuthCreds } from '../lib/ubus';
  import PasswordInput from './PasswordInput.svelte';

  interface Props {
    targets: SignInTarget[];
    busy?: boolean;
    continueLabel?: string | undefined;
    skipLabel?: string | undefined;
    onDone: () => unknown;
    onCancel: () => void;
    onSkip?: (() => void) | undefined;
  }
  let { targets, busy = $bindable(false), continueLabel, skipLabel, onDone, onCancel, onSkip }: Props = $props();

  const uid = $props.id();
  // Read once: the form is made anew for every request.
  // svelte-ignore state_referenced_locally
  const start = targets;
  let useGateway = $state(startsWithGatewayPassword(start));
  let ticked = $state<Record<string, boolean>>(Object.fromEntries(start.map((t) => [t.ip, startsTicked(t, start)])));
  let results = $state<Record<string, RowResult>>({});
  let ownPassword = $state<Record<string, string>>({});
  let trying = $state('');
  let user = $state('root');
  let password = $state('');
  let gatewayPassword = $state('');
  let gatewayKnown = $state(true);
  let error = $state('');

  const single = $derived(targets.length === 1);
  const open = $derived(targets.filter((t) => !results[t.ip]?.ok));
  const picked = $derived(open.filter((t) => ticked[t.ip]));
  const only = $derived(single ? targets[0] : undefined);
  const onlyResult = $derived(only ? results[only.ip] : undefined);

  onMount(() => {
    gatewayKnown = getVolatileAuthCreds() !== null;
  });

  function choose(gateway: boolean) {
    useGateway = gateway;
    error = '';
  }

  /** The login for the ticked routers, or null with the reason shown. */
  async function sharedLogin(): Promise<{ username: string; password: string } | null> {
    if (!useGateway) {
      if (user.trim()) return { username: user.trim(), password };
      error = tr('apSignIn.enterUser', 'Enter the username.');
      return null;
    }
    // After a page reload Flux no longer has the Gateway password: the Gateway itself checks the typed one first.
    if (!gatewayKnown) {
      if (!(await confirmAdminPassword(gatewayPassword, true))) {
        error = tr('apSignIn.notGatewayPassword', 'This is not the Gateway’s password.');
        return null;
      }
      gatewayPassword = '';
      gatewayKnown = true;
    }
    return getVolatileAuthCreds();
  }

  export async function submit(): Promise<void> {
    if (busy || !picked.length) return;
    busy = true;
    error = '';
    try {
      const login = await sharedLogin();
      if (!login) return;
      const list = picked;
      trying = list.map((t) => t.ip).join(' ');
      await Promise.all(
        list.map(async (t) => {
          // A router that refused the shared password is asked with its own from then on.
          const own = !single && results[t.ip]?.problem === 'password';
          results[t.ip] = await trySignIn(t, login.username, own ? (ownPassword[t.ip] ?? '') : login.password);
        })
      );
      trying = '';
      if (list.every((t) => results[t.ip]?.ok)) {
        password = '';
        await onDone();
      } else if (only && useGateway && results[only.ip]?.problem === 'password') {
        useGateway = false; // it has a password of its own
      }
    } finally {
      trying = '';
      busy = false;
    }
  }

  async function allowHttp(t: SignInTarget) {
    allowHttpFor(t.ip);
    await submit();
  }
  const isTrying = (ip: string) => trying.split(' ').includes(ip);
</script>

{#snippet httpNote(t: SignInTarget)}
  <div class="asi-note">
    <span>
      {tr(
        'apSignIn.http',
        'This router does not answer over HTTPS. Over plain HTTP your password crosses the local network unencrypted. Install flux-full on it for HTTPS, or allow HTTP for this router until you log out.'
      )}
    </span>
    <button class="btn sm" type="button" disabled={busy} onclick={() => allowHttp(t)}>
      {tr('apSignIn.allowHttp', 'Allow HTTP and sign in')}
    </button>
  </div>
{/snippet}

<form
  class="asi"
  onsubmit={(e) => {
    e.preventDefault();
    void submit();
  }}
>
  <div class="seg asi-seg" role="group" aria-label={tr('apSignIn.which', 'Which password')}>
    <button
      type="button"
      class:active={useGateway}
      aria-pressed={useGateway}
      disabled={busy}
      onclick={() => choose(true)}
    >
      {tr('apSignIn.gatewayPassword', 'Gateway password')}
    </button>
    <button
      type="button"
      class:active={!useGateway}
      aria-pressed={!useGateway}
      disabled={busy}
      onclick={() => choose(false)}
    >
      {tr('apSignIn.otherPassword', 'Another password')}
    </button>
  </div>

  {#if useGateway}
    {#if !gatewayKnown}
      <div>
        <label class="asi-lbl" for="{uid}-gw">{tr('apSignIn.gatewayPassword', 'Gateway password')}</label>
        <PasswordInput
          id="{uid}-gw"
          bind:value={gatewayPassword}
          placeholder={tr('reloginModal.leaveEmptyIfNoPassword', 'Leave empty if no password is set')}
          autocomplete="current-password"
          style="width:100%"
        />
        <p class="hint asi-hint">
          {tr('apSignIn.reloaded', 'Flux keeps it in memory only and forgot it when the page was reloaded.')}
        </p>
      </div>
    {/if}
  {:else}
    <div>
      <label class="asi-lbl" for="{uid}-user">{tr('common.username', 'Username')}</label>
      <input id="{uid}-user" type="text" bind:value={user} autocomplete="username" class="u-w-100p" />
    </div>
    <div>
      <label class="asi-lbl" for="{uid}-pass">{tr('common.password', 'Password')}</label>
      <PasswordInput
        id="{uid}-pass"
        bind:value={password}
        autocomplete="current-password"
        placeholder={tr('reloginModal.leaveEmptyIfNoPassword', 'Leave empty if no password is set')}
        style="width:100%"
      />
    </div>
  {/if}

  {#if only}
    {#if only.unpaired}
      <p class="hint asi-hint">
        {tr(
          'apSignIn.unpaired',
          'This router has not proved that it belongs to your network. Go on only if you set it up yourself: signing in sends it the password and pairs it.'
        )}
      </p>
    {:else if useGateway && !only.known}
      <p class="hint asi-hint">
        {tr('apSignIn.onlyYours', 'Only for a router you set up yourself: Flux sends your Gateway password to {ip}.', {
          ip: only.ip
        })}
      </p>
    {/if}
    {#if onlyResult?.problem === 'http'}
      {@render httpNote(only)}
    {:else if onlyResult?.error}
      <p class="asi-err" role="alert">{onlyResult.error}</p>
    {/if}
  {:else}
    <fieldset class="asi-list" disabled={busy}>
      <legend class="hint">
        {tr('apSignIn.pick', 'The password goes only to the routers you tick.')}
      </legend>
      {#each targets as t (t.ip)}
        {@const r = results[t.ip]}
        <div class="asi-row">
          <label class="asi-pick">
            <input type="checkbox" bind:checked={ticked[t.ip]} disabled={r?.ok} />
            <span class="asi-name"><b>{t.name}</b><small class="mono">{t.ip}</small></span>
          </label>
          <span class="asi-state">
            {#if isTrying(t.ip)}
              <span class="statechip st-sched" role="status">{tr('common.signingIn', 'Signing in…')}</span>
            {:else if r?.ok}
              <span class="statechip st-ok" role="status">{tr('apSignIn.in', 'Signed in')}</span>
            {:else if r?.problem === 'password'}
              <span class="statechip st-paused">{tr('apSignIn.wrong', 'Wrong password')}</span>
            {:else}
              {#if t.unpaired}
                <span class="statechip st-paused">{tr('pairing.chip', 'Not paired')}</span>
              {:else if t.kind === 'adopt' && !t.known}
                <span class="statechip st-sched">{tr('apSignIn.new', 'New')}</span>
              {/if}
              {#if t.kind !== 'other'}
                <span class={nodeBadge(t.kind)}>
                  {t.kind === 'mon' ? tr('pkgup.monitoredAp', 'Monitored AP') : tr('pkgup.adoptedAp', 'Adopted AP')}
                </span>
              {/if}
            {/if}
          </span>
          {#if r?.problem === 'password' && !isTrying(t.ip)}
            <div class="asi-more">
              <label class="asi-lbl" for="{uid}-own-{t.ip}">
                {tr('apSignIn.itsPassword', 'Password of {name}', { name: t.name })}
              </label>
              <PasswordInput
                id="{uid}-own-{t.ip}"
                bind:value={() => ownPassword[t.ip] ?? '', (v) => (ownPassword[t.ip] = v)}
                placeholder={tr('common.routerPassword', 'Router password')}
                autocomplete="current-password"
                style="width:100%"
              />
            </div>
          {:else if r?.problem === 'http' && !isTrying(t.ip)}
            <div class="asi-more">{@render httpNote(t)}</div>
          {:else if r?.error && !isTrying(t.ip)}
            <p class="asi-err asi-more" role="alert">{r.error}</p>
          {/if}
        </div>
      {/each}
    </fieldset>
    {#if open.some((t) => t.unpaired)}
      <p class="hint asi-hint">
        {tr(
          'apSignIn.unpairedHint',
          'Not paired: it has not proved that it belongs to your network. Tick it only if you set it up yourself; signing in pairs it.'
        )}
      </p>
    {/if}
    {#if open.some((t) => t.kind === 'adopt' && !t.known && !t.unpaired)}
      <p class="hint asi-hint">
        {tr(
          'apSignIn.newHint',
          'New: this browser has not signed in to it before. Tick it only if you set up this router yourself.'
        )}
      </p>
    {/if}
  {/if}

  {#if error}<p class="asi-err" role="alert">{error}</p>{/if}

  <div class="asi-acts" class:has-skip={Boolean(skipLabel)}>
    {#if skipLabel}
      <button class="btn asi-skip" type="button" disabled={busy} onclick={() => onSkip?.()}>{skipLabel}</button>
    {/if}
    <button class="btn" type="button" disabled={busy} onclick={onCancel}>{tr('common.cancel', 'Cancel')}</button>
    <button class="btn primary asi-go" type="submit" disabled={busy || !picked.length}>
      {busy ? tr('common.signingIn', 'Signing in…') : (continueLabel ?? tr('common.signIn', 'Sign in'))}
    </button>
  </div>
</form>

<style>
  .asi {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }
  .asi-seg {
    margin: 0 auto;
  }
  .asi-lbl {
    display: block;
    margin-bottom: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-dim);
  }
  /* Also above Modal's own `.dlg p`. */
  .asi .asi-hint,
  .asi .asi-err {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
  }
  .asi div > .asi-hint {
    margin-top: 6px;
  }
  .asi .asi-err {
    color: var(--crit-text);
  }
  .asi-list {
    border: 0;
    margin: 0;
    padding: 0;
    min-width: 0;
  }
  .asi-list legend {
    padding: 0 0 6px;
    font-size: 13px;
  }
  .asi-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px 12px;
    padding: 6px 0;
    border-bottom: 1px solid var(--line-soft);
  }
  .asi-row:last-child {
    border-bottom: 0;
  }
  .asi-pick {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    min-height: 44px;
    cursor: pointer;
  }
  .asi-name {
    min-width: 0;
    display: grid;
    overflow-wrap: anywhere;
  }
  .asi-name small {
    color: var(--ink-dim);
    font-size: 12px;
  }
  .asi-state {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 6px;
  }
  .asi-more {
    grid-column: 1 / -1;
    margin-bottom: 6px;
  }
  .asi-note {
    display: grid;
    gap: 8px;
    justify-items: start;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
    font-size: 13px;
    line-height: 1.5;
    color: var(--ink-dim);
  }
  .asi-acts {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
  }
  .asi-acts.has-skip {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .asi-skip {
    grid-column: 1 / -1;
  }
  @media (max-width: 360px) {
    .asi-state {
      flex-direction: column;
      align-items: flex-end;
    }
  }
  @media (max-width: 400px) {
    .asi .asi-seg {
      width: 100%;
    }
    .asi .asi-seg button {
      flex: 1 1 0;
      padding-inline: 4px;
      font-size: 13px;
    }
  }
  @media (max-width: 520px) {
    .asi-acts {
      display: grid;
      grid-template-columns: 1fr 1fr;
    }
    .asi-acts > .btn {
      white-space: normal;
      height: auto;
      min-height: 44px;
      line-height: 1.25;
    }
  }
</style>
