export interface TtlCacheOptions {
  /** Durée de vie d'une entrée en millisecondes. `<= 0` désactive le cache. */
  ttlMs: number;
  /** Nombre maximal d'entrées conservées. `<= 0` désactive le cache. */
  maxEntries: number;
  /** Horloge injectable (tests). */
  now?: () => number;
}

interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

/**
 * Cache mémoire générique à durée de vie bornée (Repository/Cache + Decorator).
 *
 * Purge paresseuse des entrées expirées à la lecture et à l'écriture, éviction
 * de l'entrée la plus ancienne lorsque la capacité est atteinte. Sans
 * dépendance Nest ni accès réseau, entièrement testable avec une horloge
 * injectée.
 */
export class TtlCache<K, V> {
  private readonly entries = new Map<K, CacheEntry<V>>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(options: TtlCacheOptions) {
    this.ttlMs =
      Number.isFinite(options.ttlMs) && options.ttlMs > 0 ? Math.trunc(options.ttlMs) : 0;
    this.maxEntries =
      Number.isFinite(options.maxEntries) && options.maxEntries > 0
        ? Math.trunc(options.maxEntries)
        : 0;
    this.now = options.now ?? (() => Date.now());
  }

  get enabled(): boolean {
    return this.ttlMs > 0 && this.maxEntries > 0;
  }

  get size(): number {
    this.purgeExpired();
    return this.entries.size;
  }

  get(key: K): V | undefined {
    if (!this.enabled) return undefined;
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (this.now() >= entry.expiresAt) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: K, value: V): void {
    if (!this.enabled) return;
    const now = this.now();
    this.purgeExpired(now);
    if (this.entries.has(key)) {
      // Réinsère en fin de Map pour conserver un ordre d'ancienneté simple.
      this.entries.delete(key);
    }
    while (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value as K | undefined;
      if (oldestKey === undefined) break;
      this.entries.delete(oldestKey);
    }
    this.entries.set(key, { value, expiresAt: now + this.ttlMs });
  }

  delete(key: K): boolean {
    return this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  private purgeExpired(now = this.now()): void {
    for (const [key, entry] of this.entries) {
      if (now >= entry.expiresAt) this.entries.delete(key);
    }
  }
}
