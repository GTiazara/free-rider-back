import { RoutingService } from './routing.service';
import type { RouteOption, RoutingProvider, RoutingQuery } from './routing.types';

describe('RoutingService', () => {
  it('délègue le calcul au fournisseur injecté et enveloppe routes', async () => {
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
    const provider: jest.Mocked<RoutingProvider> = {
      name: 'valhalla',
      route: jest.fn().mockResolvedValue([route]),
    };
    const service = new RoutingService(provider);
    const query: RoutingQuery = {
      from: { lat: 45.7578, lon: 4.832 },
      to: { lat: 45.7719, lon: 4.8902 },
      profile: 'car',
      alternatives: 2,
      avoidHighways: false,
      avoidTolls: false,
      avoidFerries: false,
      traffic: true,
    };

    const response = await service.route(query);

    expect(provider.route).toHaveBeenCalledWith(query);
    expect(response).toEqual({ routes: [route] });
  });
});
