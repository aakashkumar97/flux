// User decision 2026-12-28: every page asks for a sign-in to access points with the same notice (ApSignInNote).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.svelte'))
  .map((f) => ({ name: f.split('/').pop() ?? f, src: readFileSync(`src/${f}`, 'utf8') }));
const using = (re: RegExp) =>
  files
    .filter((f) => re.test(f.src))
    .map((f) => f.name)
    .sort();

test('only the notice holds the sign-in button, and only the window holds the form', () => {
  assert.deepEqual(using(/<ApSignInButton\b/), ['ApSignInNote.svelte']);
  assert.deepEqual(using(/<ApSignInForm\b/), ['ApSignInWindow.svelte']);
});

test('no page writes its own "Sign in" button (only the login page and the shared parts)', () => {
  assert.deepEqual(using(/tr\('common\.signIn'/), ['ApSignInButton.svelte', 'ApSignInForm.svelte', 'Login.svelte']);
  assert.deepEqual(using(/tr\('apSignIn\.all'/), ['ApSignInButton.svelte']);
});

test('every place that needs a sign-in uses the notice', () => {
  assert.deepEqual(using(/<ApSignInNote\b/), [
    'ApDetailPage.svelte',
    'AutoChannelPanel.svelte',
    'BackhaulPanel.svelte',
    'BeaconsList.svelte',
    'BeaconsRemoveModal.svelte',
    'ConfigHealth.svelte',
    'DeviceDrawer.svelte',
    'Devices.svelte',
    'FleetUpdateTable.svelte',
    'OverviewPorts.svelte',
    'ParentalControls.svelte',
    'ParentalPlace.svelte',
    'SnapshotPeers.svelte',
    'WifiScheduleApStatus.svelte'
  ]);
});

test('a router that is not signed in has the same words everywhere', () => {
  assert.deepEqual(using(/Sign[- ]in needed/), []);
});

test('important messages use the shared Notice, not a banner of their own', () => {
  assert.deepEqual(using(/class="[^"]*(?<![\w-])(caution|top-banner|banner-(warn|crit))(?![\w-])/), []);
  assert.doesNotMatch(readFileSync('src/app.css', 'utf8'), /^\.(caution|top-banner|banner-)/m);
});
