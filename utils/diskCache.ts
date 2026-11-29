import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Tiny stale-while-revalidate cache. On launch every cache is read from disk
 * into memory (while the loading screen is up), so screens can render their
 * last data synchronously on first paint and never flash a skeleton/spinner.
 * Keys are scoped per user so accounts never see each other's data.
 */
const PREFIX = "cache:v1:";

/** How long data fetched this session counts as fresh (skip refetch on tab hops). */
export const CACHE_FRESH_MS = 2 * 60 * 1000;

type Entry = { value: unknown; fetchedAt: number | null };
const memory = new Map<string, Entry>();

function keyFor(userId: string, name: string) {
  return `${PREFIX}${userId}:${name}`;
}

/** Load the given caches from disk into memory. Safe to call repeatedly. */
export async function primeDiskCache(
  userId: string | null | undefined,
  names: string[],
): Promise<void> {
  if (!userId) return;
  await Promise.all(
    names.map(async (name) => {
      const k = keyFor(userId, name);
      if (memory.has(k)) return;
      try {
        const raw = await AsyncStorage.getItem(k);
        if (raw) memory.set(k, { value: JSON.parse(raw), fetchedAt: null });
      } catch {
        // Unreadable cache is just a cache miss.
      }
    }),
  );
}

/** Synchronous read of whatever is in memory (after `primeDiskCache`). */
export function readMemCache<T>(
  userId: string | null | undefined,
  name: string,
): T | null {
  if (!userId) return null;
  const entry = memory.get(keyFor(userId, name));
  return entry ? (entry.value as T) : null;
}

/** True when this cache was refreshed from the network recently this session. */
export function isCacheFresh(
  userId: string | null | undefined,
  name: string,
  maxAgeMs = CACHE_FRESH_MS,
): boolean {
  if (!userId) return false;
  const at = memory.get(keyFor(userId, name))?.fetchedAt;
  return at != null && Date.now() - at < maxAgeMs;
}

export function writeDiskCache<T>(
  userId: string | null | undefined,
  name: string,
  value: T,
): void {
  if (!userId) return;
  const k = keyFor(userId, name);
  memory.set(k, { value, fetchedAt: Date.now() });
  AsyncStorage.setItem(k, JSON.stringify(value)).catch(() => {
    // Cache write is best-effort.
  });
}

const MEMORY_LIMIT = 150;

/**
 * Session-only cache for detail pages (community, profile, spot, ...). Not
 * persisted: it exists so revisiting a page paints instantly while a quiet
 * background refresh runs. Oldest entries are dropped past a size cap.
 */
export function writeMemCache<T>(
  userId: string | null | undefined,
  name: string,
  value: T,
): void {
  if (!userId) return;
  const k = keyFor(userId, name);
  memory.delete(k); // re-insert so Map order tracks recency
  memory.set(k, { value, fetchedAt: Date.now() });
  if (memory.size > MEMORY_LIMIT) {
    const oldest = memory.keys().next().value;
    if (oldest !== undefined) memory.delete(oldest);
  }
}

/**
 * Update an existing entry's value without touching its freshness clock
 * (for mirroring local, optimistic changes into the cache).
 */
export function patchMemCache<T>(
  userId: string | null | undefined,
  name: string,
  value: T,
): void {
  if (!userId) return;
  const k = keyFor(userId, name);
  const entry = memory.get(k);
  if (entry) entry.value = value;
}

/** Drop one entry (e.g. after deleting the thing it describes). */
export function clearMemCache(
  userId: string | null | undefined,
  name: string,
): void {
  if (!userId) return;
  memory.delete(keyFor(userId, name));
}

/** Detail pages: data older than this is refreshed quietly on open. */
export const DETAIL_FRESH_MS = 8 * 1000;

/** Back-compat async read (memory first, then disk). */
export async function readDiskCache<T>(
  userId: string | null | undefined,
  name: string,
): Promise<T | null> {
  await primeDiskCache(userId, [name]);
  return readMemCache<T>(userId, name);
}
