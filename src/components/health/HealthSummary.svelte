<script lang="ts">
  import { tr } from '../../lib/i18n';
  // What the scan found, in numbers, and which fixes of the last run did not apply.
  import type { AuditFinding, RouterAuditSummary } from '../../lib/audit';
  import { scannedLabel, type FixFailure } from '../../lib/configHealthView';
  import Notice from '../Notice.svelte';

  interface Props {
    routers: RouterAuditSummary[];
    findings: AuditFinding[];
    fixFailures: FixFailure[];
  }
  let { routers, findings, fixFailures }: Props = $props();
  const criticalCount = $derived(findings.filter((f) => f.severity === 'critical').length);
</script>

<div class="tiles u-cols-repeat-auto-fit-minmax-160-1fr u-mb-18">
  <div class="tile">
    <div class="k">{tr('configHealth.routersScanned', 'Routers Scanned')}</div>
    <div class="v">{scannedLabel(routers)}</div>
  </div>
  <div class="tile">
    <div class="k">{tr('configHealth.totalFindings', 'Total Findings')}</div>
    <div class="v">{findings.length}</div>
  </div>
  <div class="tile">
    <div class="k">{tr('configHealth.critical', 'Critical')}</div>
    <div class="v" style={criticalCount ? 'color:var(--crit-text)' : ''}>{criticalCount}</div>
  </div>
  <div class="tile">
    <div class="k">{tr('configHealth.outOfSyncAps', 'Out-of-Sync APs')}</div>
    <div class="v">{routers.filter((r) => r.outOfSync).length}</div>
  </div>
</div>

{#if fixFailures.length}
  <Notice tone="crit" role="alert">
    <b>
      {tr('configHealth.fixDidNotApply', '{count} fix{v} did not apply', {
        count: fixFailures.length,
        v: fixFailures.length === 1 ? '' : 'es'
      })}
    </b>
    <ul class="u-m-4-0-0 u-pl-18">
      {#each fixFailures as x (x.findingId)}
        <li><b>{x.router}</b>: {x.title}: {x.error}</li>
      {/each}
    </ul>
  </Notice>
{/if}
