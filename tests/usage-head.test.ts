import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync('src/screens/UsageHistory.svelte', 'utf8');

test('usage history: period tabs and legend are in the Internet usage card header', () => {
  const start = src.indexOf('class:head-mid={hasChart}');
  const head = src.slice(start, src.indexOf('<div class="panel-b">', start));
  assert.ok(start > 0);
  assert.match(head, /\{#if hasChart\}/);
  assert.match(head, /role="tablist"/);
  assert.match(head, /u-bg-rate-down/);
  assert.match(head, /u-bg-rate-up/);
  assert.equal(src.split('role="tablist"').length, 2, 'one set of period tabs');
});

test('chart legends: the color bar is centred on its label', () => {
  assert.match(readFileSync('src/app.css', 'utf8'), /^\.lg\{[^}]*vertical-align:middle/m);
});
