export interface CachedDetailEntry<T> {
  data: T;
  etag?: string;
  marketUpdatedAt?: string;
  checkedAt: number;
}

class DetailLruCache<T> {
  private map = new Map<string, CachedDetailEntry<T>>();
  private hydrated = false;

  constructor(
    private readonly storageKey: string,
    private readonly maxEntries: number
  ) {}

  private hydrate(): void {
    if (this.hydrated) return;
    this.hydrated = true;
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const raw = window.localStorage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        if (
          Array.isArray(item) &&
          typeof item[0] === 'string' &&
          item[1] &&
          typeof item[1] === 'object' &&
          'data' in item[1]
        ) {
          this.map.set(item[0], item[1] as CachedDetailEntry<T>);
        }
      }
      this.evictExcess();
    } catch {
      // Ignore malformed localStorage cache
    }
  }

  private evictExcess(): void {
    while (this.map.size > this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      this.map.delete(oldestKey);
    }
  }

  private persist(): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const serialized = JSON.stringify(Array.from(this.map.entries()));
      window.localStorage.setItem(this.storageKey, serialized);
    } catch {
      // If storage quota is exceeded, trim oldest half and retry once
      try {
        const half = Math.floor(this.map.size / 2);
        let removed = 0;
        for (const key of this.map.keys()) {
          if (removed >= half) break;
          this.map.delete(key);
          removed++;
        }
        window.localStorage.setItem(
          this.storageKey,
          JSON.stringify(Array.from(this.map.entries()))
        );
      } catch {
        // Ignore storage errors (e.g. private browsing)
      }
    }
  }

  get(key: string): CachedDetailEntry<T> | null {
    this.hydrate();
    const entry = this.map.get(key);
    if (!entry) return null;
    // Refresh LRU position
    this.map.delete(key);
    this.map.set(key, entry);
    return entry;
  }

  set(key: string, entry: CachedDetailEntry<T>): void {
    this.hydrate();
    this.map.delete(key);
    this.map.set(key, entry);
    this.evictExcess();
    this.persist();
  }

  touch(key: string, marketUpdatedAt?: string): void {
    const existing = this.get(key);
    if (!existing) return;
    this.set(key, {
      ...existing,
      marketUpdatedAt: marketUpdatedAt ?? existing.marketUpdatedAt,
      checkedAt: Date.now(),
    });
  }
}

export function shouldRevalidateDetail<T>(
  entry: CachedDetailEntry<T>,
  marketUpdatedAt: string | undefined,
  checkIntervalMs: number
): boolean {
  if (marketUpdatedAt && entry.marketUpdatedAt !== marketUpdatedAt) {
    return true;
  }
  return Date.now() - entry.checkedAt >= checkIntervalMs;
}

export const historyDetailCache = new DetailLruCache<any>('poe_compass_history_cache_v1', 60);
export const tooltipDetailCache = new DetailLruCache<any>('poe_compass_tooltip_cache_v1', 120);

