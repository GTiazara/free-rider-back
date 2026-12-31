import { GeocodingService } from './geocoding.service';
import type { GeocodingPlace, GeocodingProvider } from './geocoding.types';

describe('GeocodingService', () => {
  it('délègue la recherche au fournisseur injecté et enveloppe results', async () => {
    const place: GeocodingPlace = {
      id: 'photon:N:42',
      label: 'Marseille',
      subtitle: 'Provence-Alpes-Côte d’Azur, France',
      lat: 43.2965,
      lon: 5.3698,
      type: 'city',
    };
    const provider: jest.Mocked<GeocodingProvider> = {
      name: 'photon',
      search: jest.fn().mockResolvedValue([place]),
    };

    const service = new GeocodingService(provider);
    const query = { q: 'Marseille', limit: 3, lat: 43.3, lon: 5.37, lang: 'fr' };
    const response = await service.search(query);

    expect(provider.search).toHaveBeenCalledWith(query);
    expect(response).toEqual({ results: [place] });
  });
});
