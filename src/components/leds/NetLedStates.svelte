<script lang="ts">
  // What the internet status light shows and what it means, in one line; the current state is marked.
  import { tr } from '../../lib/i18n';
  import { NET_LED_STATES, type NetLedState, type NetLedStyle } from '../../lib/netLed';

  interface Props {
    style: NetLedStyle;
    lit: NetLedState | null;
  }
  let { style, lit }: Props = $props();

  const names = $derived<Record<NetLedState, string>>(
    style === 'colour'
      ? {
          online: tr('netLed.green', 'Green: internet works'),
          nonet: tr('netLed.yellow', 'Yellow: no internet'),
          down: tr('netLed.red', 'Red: no connection')
        }
      : {
          online: tr('netLed.steady', 'Steady: internet works'),
          nonet: tr('netLed.slowBlink', 'Slow blink: no internet'),
          down: tr('netLed.fastBlink', 'Fast blink: no connection')
        }
  );
</script>

<ul>
  {#each NET_LED_STATES as s (s)}
    <li class:lit={lit === s} aria-current={lit === s ? 'true' : undefined}>
      <span class="bulb {style} {s}" aria-hidden="true"></span>{names[s]}
    </li>
  {/each}
</ul>

<style>
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 0 0 0 -10px;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 10px;
    border: 1px solid transparent;
    border-radius: 999px;
    font-size: 12.5px;
    color: var(--ink-dim);
  }
  li.lit {
    border-color: var(--line);
    background: var(--panel-2);
    color: var(--ink);
    font-weight: 700;
  }
  .bulb {
    --c: var(--dot-good);
    flex: 0 0 auto;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--c);
  }
  .bulb.colour.nonet {
    --c: var(--warn);
  }
  .bulb.colour.down {
    --c: var(--dot-crit);
  }
  /* Like the light itself: every colour blinks slowly. */
  .bulb.colour,
  .bulb.blink.nonet {
    animation: net-led-blink 2s steps(1) infinite;
  }
  .bulb.blink.down {
    animation: net-led-blink 0.6s steps(1) infinite;
  }
  @keyframes net-led-blink {
    50% {
      opacity: 0.15;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .bulb {
      animation: none;
    }
  }
</style>
