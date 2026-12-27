// Access points this browser has signed in to before, by MAC address. Any device on the network can announce itself
// as an Adopted AP (S-10, S-11), so the sign-in window ticks only these in advance; a new one is ticked by the person.
// Holds no secret: a MAC address here gives nobody access to anything.
const KEY = 'flux-known-aps';
const MAX = 64;
const norm = (mac: string | undefined): string => {
  const m = String(mac ?? '')
    .trim()
    .toLowerCase();
  return /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(m) ? m : '';
};

function read(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(raw) ? raw.map((m) => norm(String(m))).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function write(list: string[]): void {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: every access point counts as new */
  }
}

export const isKnownAp = (mac: string | undefined): boolean => {
  const m = norm(mac);
  return m !== '' && read().includes(m);
};

export function noteKnownAp(mac: string | undefined): void {
  const m = norm(mac);
  if (m) write([...read().filter((x) => x !== m), m]);
}

/** Removed from the network: it counts as new if it ever comes back. */
export function forgetKnownAp(mac: string | undefined): void {
  const m = norm(mac);
  if (m) write(read().filter((x) => x !== m));
}
