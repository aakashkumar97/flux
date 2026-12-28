import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { weeklyUsage, yearlyUsage } from '../src/lib/history';
import { showBarLabel, tipAlign } from '../src/lib/chartTip';

const day = (y: number, m: number, d: number, rx: number, tx: number) => ({ date: { year: y, month: m, day: d }, rx, tx });

test('Usage History weekly totals add each day to the week starting on its Monday', () => {
  // 2026-12-07 is a Monday; 12-13 (Sun) is the same week; 12-14 starts the next one.
  const weeks = weeklyUsage([day(2026, 12, 7, 10, 1), day(2026, 12, 13, 5, 2), day(2026, 12, 14, 7, 3), { rx: 9, tx: 9 }]);
  assert.deepEqual(weeks, [{ label: 'Dec 7', rx: 15, tx: 3 }, { label: 'Dec 14', rx: 7, tx: 3 }]);
  // A week spanning a new year keeps one bucket.
  assert.equal(weeklyUsage([day(2026, 12, 31, 1, 1), day(2027, 1, 2, 1, 1)]).length, 1);
});

test('Usage History yearly totals come from vnstat years', () => {
  assert.deepEqual(yearlyUsage([{ date: { year: 2025 }, rx: '100', tx: 50 }, { date: {}, rx: 1, tx: 1 }]), [{ label: '2025', rx: 100, tx: 50 }]);
});

test('bar tooltips anchor inward at the chart edges', () => {
  assert.equal(tipAlign(0, 30), 'start');
  assert.equal(tipAlign(15, 30), 'center');
  assert.equal(tipAlign(29, 30), 'end');
  assert.equal(tipAlign(1, 2), 'end');
});

test('bar labels: all of a short chart; every fifth of a long one, always the newest', () => {
  const shown = (n: number) => Array.from({ length: n }, (_, i) => i).filter((i) => showBarLabel(i, n));
  assert.equal(shown(14).length, 14);
  assert.deepEqual(shown(30), [4, 9, 14, 19, 24, 29]);
  assert.deepEqual(shown(28), [2, 7, 12, 17, 22, 27]);
  assert.deepEqual(shown(0), []);
});

test('Usage History and Speed & Uptime draw their bars with the same component', () => {
  for (const f of ['src/screens/UsageHistory.svelte', 'src/components/speed/SpeedChart.svelte']) {
    const src = readFileSync(f, 'utf8');
    assert.match(src, /<RateBars \{bars\}/, f);
    assert.doesNotMatch(src, /BarTip/, f);
  }
});
