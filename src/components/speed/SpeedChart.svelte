<script lang="ts">
  import { tr } from '../../lib/i18n';
  // Bar chart of the last 14 speed test runs (oldest first).
  import type { RateBar } from '../../lib/chartTip';
  import type { SpeedTestResult } from '../../lib/monitor';
  import { barPct, chartPeak, chartRuns, fmtDay, fmtTs } from '../../lib/speedUptimeView';
  import RateBars from '../RateBars.svelte';

  interface Props {
    results: SpeedTestResult[];
  }
  let { results }: Props = $props();

  const runs = $derived(chartRuns(results));
  const peak = $derived(chartPeak(runs));
  const bars = $derived(
    runs.map(
      (r): RateBar => ({
        label: fmtDay(r.ts),
        tip: fmtTs(r.ts),
        down: `${r.downMbps.toFixed(1)} Mbps`,
        up: `${r.upMbps.toFixed(1)} Mbps`,
        value: String(Math.round(r.downMbps)),
        downPct: barPct(r.downMbps, peak),
        upPct: barPct(r.upMbps, peak)
      })
    )
  );
</script>

{#if runs.length}
  <div class="sp-legend hint">
    <span><i class="lg u-bg-rate-down"></i> {tr('common.downloadMbps', 'Download (Mbps)')}</span>
    <span><i class="lg u-bg-rate-up"></i> {tr('common.uploadMbps', 'Upload (Mbps)')}</span>
  </div>
  <RateBars {bars} label={tr('speedChart.speedTestHistory', 'Speed test history')} />
{/if}

<style>
  .sp-legend {
    display: flex;
    justify-content: flex-end;
    gap: 14px;
    margin-bottom: 10px;
    font-size: 12px;
  }
</style>
