import { TtlCache } from './ttl-cache';

describe('TtlCache', () => {
  it('retourne une entrée valide puis l’oublie après expiration (horloge injectée)', () => {
    let now = 1000;
    const cache = new TtlCache<string, number>({
      ttlMs: 500,
      maxEntries: 10,
      now: () => now,
    });

    cache.set('a', 1);
    expect(cache.get('a')).toBe(1);
    expect(cache.size).toBe(1);

    now = 1499;
    expect(cache.get('a')).toBe(1);

    now = 1500;
    expect(cache.get('a')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('rime l’entrée existante et évince la plus ancienne au-delà de la capacité', () => {
    const cache = new TtlCache<string, number>({ ttlMs: 1000, maxEntries: 2 });

    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('a', 3);
    expect(cache.get('a')).toBe(3);

    cache.set('c', 4);
    // « b » était la plus ancienne après la réinsertion de « a ».
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(3);
    expect(cache.get('c')).toBe(4);
    expect(cache.size).toBe(2);
  });

  it('purge les entrées expirées avant d’appliquer l’éviction', () => {
    let now = 0;
    const cache = new TtlCache<string, number>({
      ttlMs: 100,
      maxEntries: 2,
      now: () => now,
    });

    cache.set('a', 1);
    cache.set('b', 2);
    now = 150;
    cache.set('c', 3);
    expect(cache.get('c')).toBe(3);
    expect(cache.size).toBe(1);
  });

  it('est désactivé quand ttlMs ou maxEntries est non positif', () => {
    const disabledByTtl = new TtlCache<string, number>({ ttlMs: 0, maxEntries: 10 });
    disabledByTtl.set('a', 1);
    expect(disabledByTtl.enabled).toBe(false);
    expect(disabledByTtl.get('a')).toBeUndefined();

    const disabledBySize = new TtlCache<string, number>({ ttlMs: 1000, maxEntries: 0 });
    disabledBySize.set('a', 1);
    expect(disabledBySize.get('a')).toBeUndefined();
  });

  it('supporte delete et clear', () => {
    const cache = new TtlCache<string, number>({ ttlMs: 1000, maxEntries: 10 });
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.delete('a')).toBe(true);
    expect(cache.get('a')).toBeUndefined();
    cache.clear();
    expect(cache.size).toBe(0);
  });
});
