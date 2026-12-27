// Global search over the cards and sub tabs of every page (index: scripts/search-index.mjs, loaded when the search
// opens). Menu and page names are searched by CommandPalette itself (nav.ts).
import { t, tr } from './i18n';
import { foldText, pageMeta, pageMetaFor, resolveRoute } from './nav';

/** card, sub tab */
export type EntryKind = 'c' | 't';
export type IndexRow = [kind: EntryKind, text: string, key?: string, tabs?: string[]];
export type SearchIndex = Record<string, IndexRow[]>;

export interface SearchEntry {
  page: string;
  kind: EntryKind;
  label: string;
  /** Sub tabs that lead to it. '+' = one of the others; '@manage' = a router's page behind Beacons, Manage. */
  tabs: string[];
  /** Where it is: "Local Network › IP & DHCP". */
  path: string;
}

const MAX = 40;

export function buildEntries(index: SearchIndex): SearchEntry[] {
  return Object.entries(index).flatMap(([page, rows]) => {
    const at = resolveRoute(page);
    const title = pageMetaFor(at.id, at.tab).title;
    const base = [pageMeta(page).hubTitle, title].filter((x): x is string => Boolean(x));
    return rows
      .map(([kind, text, key = '', tabs = []]): SearchEntry => {
        const inner = (kind === 't' ? tabs.slice(0, -1) : tabs)
          .filter((x) => x !== '+')
          .map((x) => (x === '@manage' ? tr('search.manage', 'Manage') : x));
        return { page, kind, label: key ? t(key, undefined, text) : text, tabs, path: [...base, ...inner].join(' › ') };
      })
      .filter((e) => e.tabs.length > 0 || e.label !== title); // a card named like its page: the page is listed
  });
}

/** Best matches first. Every word must be found, and at least one of them in the name itself, not only in its page. */
export function searchEntries(entries: SearchEntry[], query: string): SearchEntry[] {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  const whole = words.join(' ');
  if (whole.length < 2) return [];
  return entries
    .flatMap((e) => {
      const label = foldText(e.label);
      const path = foldText(e.path);
      if (!words.some((w) => label.includes(w)) || !words.every((w) => label.includes(w) || path.includes(w)))
        return [];
      const rank = label === whole ? 0 : label.startsWith(whole) ? 1 : words.every((w) => label.includes(w)) ? 2 : 3;
      // Cards of this router come before the same ones on another router's page.
      return [{ e, rank: rank * 2 + (e.tabs.includes('@manage') ? 1 : 0) }];
    })
    .sort((a, b) => a.rank - b.rank)
    .slice(0, MAX)
    .map((h) => h.e);
}
