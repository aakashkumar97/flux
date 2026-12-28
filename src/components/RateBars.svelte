<script lang="ts">
  import { tr } from '../lib/i18n';
  // Download + upload bars side by side, one framed column per run or period, with the shared tooltip.
  // Used by Speed & Uptime and Usage History, so both charts always look the same.
  import { DENSE_BARS, showBarLabel, tipAlign, type RateBar } from '../lib/chartTip';
  import BarTip from './BarTip.svelte';

  interface Props {
    /** Oldest first. */
    bars: RateBar[];
    label: string;
    /** Room for a longer text under the bars, such as "142.0 GB". */
    wide?: boolean;
  }
  let { bars, label, wide = false }: Props = $props();

  /** Many columns: slim bars, no numbers under them (the tooltip has them) and only some dates. */
  const dense = $derived(bars.length > DENSE_BARS);
  let chart = $state<HTMLDivElement>();

  /** Side the open tooltip grows to, from where its column is on screen: the chart may be scrolled. */
  let align = $state<ReturnType<typeof tipAlign>>('center');
  function placeTip(e: Event & { currentTarget: HTMLElement }) {
    if (!chart) return;
    const col = e.currentTarget.getBoundingClientRect();
    const box = chart.getBoundingClientRect();
    align = tipAlign(col.left + col.width / 2 - box.left, box.width);
  }

  // Where the columns do not all fit (phones), start at the newest one.
  $effect(() => {
    if (chart && bars.length) chart.scrollLeft = chart.scrollWidth;
  });
</script>

<div class="rb-chart" class:dense class:wide={wide && !dense} role="group" aria-label={label} bind:this={chart}>
  {#each bars as b, idx (idx)}
    <button
      type="button"
      class="bar-wrap has-tip"
      aria-label={`${b.tip}: ${tr('common.download', 'Download')} ${b.down}, ${tr('common.upload', 'Upload')} ${b.up}`}
      onpointerenter={placeTip}
      onfocus={placeTip}
    >
      <BarTip label={b.tip} down={b.down} up={b.up} {align} />
      <div class="rb-bars">
        <i class="dn" style="height:{b.downPct}%"></i>
        <i class="up" style="height:{b.upPct}%"></i>
      </div>
      {#if !dense}<b>{b.value}</b>{/if}
      <span class="hint">{showBarLabel(idx, bars.length) ? b.label : ''}</span>
    </button>
  {/each}
</div>

<style>
  .rb-chart {
    display: flex;
    align-items: flex-end;
    gap: 10px;
    height: 150px;
    padding: 6px 2px 0;
    overflow-x: auto;
  }
  .bar-wrap {
    all: unset;
    position: relative;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    min-width: 34px;
    flex: 1;
    font-size: 11.5px;
    white-space: nowrap;
  }
  .rb-bars {
    width: 100%;
    max-width: 30px;
    height: 104px;
    display: flex;
    align-items: flex-end;
    gap: 3px;
    padding: 3px;
    border-radius: 8px;
    background: var(--panel-2);
    border: 1px solid var(--line-soft);
  }
  .rb-bars i {
    flex: 1;
    display: block;
    border-radius: 3px 3px 0 0;
    transition: height 0.3s;
  }
  .rb-bars i.dn {
    background: var(--rate-down);
  }
  .rb-bars i.up {
    background: var(--rate-up);
  }
  .wide .bar-wrap {
    min-width: 56px;
  }
  .dense {
    gap: 4px;
    padding-inline: 6px;
  }
  .dense .bar-wrap {
    min-width: 24px;
  }
  .dense .rb-bars {
    height: 121px;
    gap: 2px;
    padding: 2px;
    border-radius: 6px;
  }
  .dense .hint {
    height: 16px;
  }
</style>
