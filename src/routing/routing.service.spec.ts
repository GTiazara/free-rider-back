import { BadGatewayException } from '@nestjs/common';
import { TtlCache } from '../common/cache/ttl-cache';
import { RoutingService, routingCacheKey } from './routing.service';
import type { RouteOption, RoutingProvider, RoutingQuery, RoutingResponse } from './routing.types';

const route: RouteOption = {
  id: 'primary',
  profile: 'car',
  distanceMeters: 17407,
  durationSeconds: 1565,
  geometry: [
    { lat: 45.7578, lon: 4.832 },
    { lat: 45.7719, lon: 4.8902 },
  ],
  steps: [],
};

const baseQuery: RoutingQuery = {
  from: { lat: 45.7578, lon: 4.832 },
  to: { lat: 45.7719, lon: 4.8902 },
  profile: 'car',
  alternatives: 2,
  avoidHighways: false,
  avoidTolls: false,
  avoidFerries: false,
  traffic: true,
};

function makeProvider(): jest.Mocked<RoutingProvider> {
  return {
    name: 'valhalla',
    route: jest.fn().mockResolvedValue([route]),
  };
}

describe('RoutingService', () => {
  it('délègue le calcul au fournisseur injecté et enveloppe routes', async () => {
    const provider = makeProvider();
    const service = new RoutingService(provider);

    const response = await service.route(baseQuery);

    expect(provider.route).toHaveBeenCalledWith(baseQuery);
    expect(response).toEqual({ routes: [route] });
  });

  it('sert la même requête depuis le cache TTL sans rappeler le fournisseur', async () => {
    let now = 0;
    const provider = makeProvider();
    const cache = new TtlCache<string, RoutingResponse>({
      ttlMs: 1000,
      maxEntries: 10,
      now: () => now,
    });
    const service = new RoutingService(provider, cache);

    const first = await service.route(baseQuery);
    now = 500;
    const second = await service.route({ ...baseQuery, from: { ...baseQuery.from } });

    expect(provider.route).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);

    now = 1000;
    await service.route(baseQuery);
    expect(provider.route).toHaveBeenCalledTimes(2);
  });

  it('traite comme des clés distinctes toute variation de paramètre', async () => {
    const provider = makeProvider();
    const cache = new TtlCache<string, RoutingResponse>({ ttlMs: 60_000, maxEntries: 50 });
    const service = new RoutingService(provider, cache);

    await service.route(baseQuery);
    await service.route({ ...baseQuery, profile: 'motorcycle' });
    await service.route({ ...baseQuery, alternatives: 1 });
    await service.route({ ...baseQuery, avoidTolls: true });
    await service.route({ ...baseQuery, traffic: false });
    await service.route({ ...baseQuery, to: { lat: 45.8, lon: 4.9 } });

    expect(provider.route).toHaveBeenCalledTimes(6);
    expect(routingCacheKey(baseQuery)).toBe(routingCacheKey({ ...baseQuery }));
  });

  it('ne met jamais en cache une erreur du fournisseur', async () => {
    const provider = makeProvider();
    provider.route.mockRejectedValueOnce(new BadGatewayException('indisponible'));
    const cache = new TtlCache<string, RoutingResponse>({ ttlMs: 60_000, maxEntries: 10 });
    const service = new RoutingService(provider, cache);

    await expect(service.route(baseQuery)).rejects.toBeInstanceOf(BadGatewayException);
    const response = await service.route(baseQuery);

    expect(provider.route).toHaveBeenCalledTimes(2);
    expect(response).toEqual({ routes: [route] });
  });

  it('reste fonctionnel sans cache ou lorsque le cache est désactivé', async () => {
    const provider = makeProvider();
    const disabled = new TtlCache<string, RoutingResponse>({ ttlMs: 0, maxEntries: 10 });
    const service = new RoutingService(provider, disabled);

    await service.route(baseQuery);
    await service.route(baseQuery);

    expect(provider.route).toHaveBeenCalledTimes(2);
  });
});
