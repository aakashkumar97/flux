// U-ICONS: one icon set, every icon that is used exists, and different pages do not share one picture by accident.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { QUICK_PAGES, nav } from '../src/lib/nav';
import { guessKind } from '../src/lib/clients';

const sprite = readFileSync('src/components/IconSprite.svelte', 'utf8');
const symbols = new Map([...sprite.matchAll(/<symbol id="([^"]+)"([^>]*)>/g)].map((m) => [m[1]!, m[2]!]));
const sources = (readdirSync('src', { recursive: true }) as string[])
  .filter((f) => /\.(svelte|ts)$/.test(f) && !f.endsWith('IconSprite.svelte'))
  .map((f) => [f, readFileSync(`src/${f}`, 'utf8')] as const);

test('every icon that is used exists, and none is defined twice', () => {
  const missing = sources.flatMap(([f, s]) =>
    [...s.matchAll(/['"`#]([id]-[a-z][a-z0-9-]*)['"`]/g)]
      .map((m) => m[1]!)
      .filter((id) => /^(i|d)-/.test(id) && !symbols.has(id))
      .map((id) => `${f}: ${id}`)
  );
  assert.deepEqual(missing, []);
  assert.equal([...sprite.matchAll(/<symbol id=/g)].length, symbols.size);
});

test('drawn on one grid; the menu and device icons share one line weight', () => {
  for (const [id, attrs] of symbols) if (id !== 'i-flux') assert.match(attrs, /viewBox="0 0 24 24"/, id);
  const used = [
    ...nav.flatMap((g) => g.items.map((i) => i.icon)),
    ...QUICK_PAGES.map((p) => p.icon),
    ...[...symbols.keys()].filter((k) => k.startsWith('d-'))
  ];
  for (const id of used) if (id !== 'i-bell') assert.match(symbols.get(id) ?? '', /stroke-width="1\.8"/, id);
});

test('each page has its own icon', () => {
  const by = new Map<string, string[]>();
  for (const p of QUICK_PAGES) by.set(p.icon, [...(by.get(p.icon) ?? []), p.id]);
  assert.deepEqual(
    [...by].filter(([, ids]) => ids.length > 1),
    []
  );
  const side = nav.flatMap((g) => g.items.map((i) => i.icon));
  assert.equal(new Set(side).size, side.length, 'sidebar');
});

test('no text characters stand in for icons', () => {
  const found = sources
    .filter(([f, s]) => f.endsWith('.svelte') && /[✕✎⚙▲▼✓]/u.test(s.replace(/<style>[\s\S]*/, '')))
    .map(([f]) => f);
  assert.deepEqual(found, []);
});

test('device names pick cameras, watches, NAS and smart home devices', () => {
  const want: Record<string, string> = {
    'front-doorbell': 'd-camera',
    'Reolink-E1': 'd-camera',
    'Galaxy-Watch6': 'd-watch',
    'Synology-DS220': 'd-nas',
    'home nas': 'd-nas',
    'shelly1-A4CF12': 'd-iot',
    ESP_3C71BF: 'd-iot',
    esp32: 'd-iot',
    'Galaxy-S24': 'd-phone',
    'esperanza-laptop': 'd-laptop',
    'Nintendo Switch': 'd-game',
    webcampus: 'd-generic'
  };
  for (const [name, kind] of Object.entries(want)) assert.equal(guessKind(name), kind, name);
});
