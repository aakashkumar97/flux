<script lang="ts">
  // The one card for an important message (user decision 2026-12-28): the text on the left, at most a few buttons on
  // the right (action, `btn sm`). The words, the buttons and what they do differ; the look does not. No icons.
  import type { Snippet } from 'svelte';
  interface Props {
    /** warn: needs attention. crit: something is broken. good: checked and fine. info: a plain remark. */
    tone?: 'warn' | 'crit' | 'good' | 'info';
    role?: 'status' | 'note' | 'alert';
    /** Width or margin utilities (u-…) only. */
    class?: string;
    children: Snippet;
    action?: Snippet | undefined;
  }
  let { tone = 'warn', role = 'status', class: extra = '', children, action }: Props = $props();
</script>

<div class="notice {tone} {extra}" {role}>
  <div class="notice-text">{@render children()}</div>
  {#if action}<div class="notice-act">{@render action()}</div>{/if}
</div>

<style>
  .notice {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    margin: 0 0 14px;
    padding: 10px 12px;
    border: 1px solid var(--line-soft);
    border-radius: 10px;
    background: var(--panel-2);
    color: var(--ink);
    font-size: 13px;
    line-height: 1.5;
  }
  .notice:last-child {
    margin-bottom: 0;
  }
  .warn {
    border-color: var(--warn);
  }
  .crit {
    border-color: var(--crit);
  }
  .good {
    border-color: var(--good);
  }
  /* The text wraps beside the buttons; they go below it only when there is no room. */
  .notice-text {
    flex: 1 1 240px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .notice-act {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .notice-act:empty {
    display: none;
  }
</style>
