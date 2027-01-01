import { BadGatewayException } from '@nestjs/common';
import { TtlCache } from '../common/cache/ttl-cache';
import { GeocodingService, geocodingCacheKey } from './geocoding.service';
import type {
  GeocodingPlace,
  GeocodingProvider,
  GeocodingSearchQuery,
  GeocodingSearchResponse,
} from './geocoding.types';

const place: GeocodingPlace = {
  id: 'photon:N:42',
  label: 'Marseille',
  subtitle: 'Provence-Alpes-Côte d’Azur, France',
  lat: 43.2965,
  lon: 5.3698,
  type: 'city',
};

const baseQuery: GeocodingSearchQuery = {
  q: 'Marseille',
  limit: 3,
  lat: 43.3,
  lon: 5.37,
  lang: 'fr',
};

function makeProvider(): jest.Mocked<GeocodingProvider> {
  return {
    name: 'photon',
    search: jest.fn().mockResolvedValue([place]),
  };
}

describe('GeocodingService', () => {
  it('délègue la recherche au fournisseur injecté et enveloppe results', async () => {
    const provider = makeProvider();
    const service = new GeocodingService(provider);

    const response = await service.search(baseQuery);

    expect(provider.search).toHaveBeenCalledWith(baseQuery);
    expect(response).toEqual({ results: [place] });
  });

  it('met en cache les succès identiques dans le TTL puis expire', async () => {
    let now = 100;
    const provider = makeProvider();
    const cache = new TtlCache<string, GeocodingSearchResponse>({
      ttlMs: 500,
      maxEntries: 10,
      now: () => now,
    });
    const service = new GeocodingService(provider, cache);

    const first = await service.search(baseQuery);
    now = 599;
    const second = await service.search({ ...baseQuery });
    expect(provider.search).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);

    now = 600;
    await service.search(baseQuery);
    expect(provider.search).toHaveBeenCalledTimes(2);
  });

  it('distingue les clés selon q, limit, lat, lon et lang', async () => {
    const provider = makeProvider();
    const cache = new TtlCache<string, GeocodingSearchResponse>({ ttlMs: 60_000, maxEntries: 50 });
    const service = new GeocodingService(provider, cache);

    await service.search(baseQuery);
    await service.search({ ...baseQuery, q: 'Lyon' });
    await service.search({ ...baseQuery, limit: 5 });
    await service.search({ ...baseQuery, lat: 43.4 });
    await service.search({ ...baseQuery, lon: 5.4 });
    await service.search({ ...baseQuery, lang: 'en' });
    await service.search({ q: 'Marseille', limit: 3, lang: 'fr' });

    expect(provider.search).toHaveBeenCalledTimes(7);
    expect(geocodingCacheKey(baseQuery)).toBe(geocodingCacheKey({ ...baseQuery }));
  });

  it('ne met jamais en cache une erreur du fournisseur', async () => {
    const provider = makeProvider();
    provider.search.mockRejectedValueOnce(new BadGatewayException('indisponible'));
    const cache = new TtlCache<string, GeocodingSearchResponse>({ ttlMs: 60_000, maxEntries: 10 });
    const service = new GeocodingService(provider, cache);

    await expect(service.search(baseQuery)).rejects.toBeInstanceOf(BadGatewayException);
    await service.search(baseQuery);

    expect(provider.search).toHaveBeenCalledTimes(2);
  });

  it('désactive le cache quand le TTL vaut 0', async () => {
    const provider = makeProvider();
    const cache = new TtlCache<string, GeocodingSearchResponse>({ ttlMs: 0, maxEntries: 10 });
    const service = new GeocodingService(provider, cache);

    await service.search(baseQuery);
    await service.search(baseQuery);

    expect(provider.search).toHaveBeenCalledTimes(2);
  });
});
