import { BadGatewayException, GatewayTimeoutException } from '@nestjs/common';
import {
  NominatimGeocodingAdapter,
  normalizeNominatimResponse,
} from './nominatim-geocoding.adapter';
import {
  PhotonGeocodingAdapter,
  normalizePhotonResponse,
} from './photon-geocoding.adapter';

describe('Adaptateurs de géocodage', () => {
  describe('normalizePhotonResponse', () => {
    it('normalise les features Photon valides et ignore les entrées invalides', () => {
      const results = normalizePhotonResponse({
        features: [
          {
            geometry: { coordinates: [4.8357, 45.764] },
            properties: {
              osm_id: 123,
              osm_type: 'N',
              name: 'Place Bellecour',
              street: 'Rue de la République',
              postcode: '69002',
              city: 'Lyon',
              country: 'France',
              type: 'square',
            },
          },
          {
            geometry: { coordinates: [NaN, 45.0] as [number, number] },
            properties: { name: 'Invalide' },
          },
          {
            geometry: { coordinates: [2.35] as unknown as [number, number] },
            properties: { name: 'Coordonnées incomplètes' },
          },
        ],
      });

      expect(results).toEqual([
        {
          id: 'photon:N:123',
          label: 'Place Bellecour',
          subtitle: 'Rue de la République, 69002 Lyon, France',
          lat: 45.764,
          lon: 4.8357,
          type: 'square',
        },
      ]);
    });

    it('construit un libellé de repli à partir de la rue ou de la ville', () => {
      const results = normalizePhotonResponse({
        features: [
          {
            geometry: { coordinates: [2.35, 48.85] },
            properties: {
              housenumber: '10',
              street: 'Rue de Rivoli',
              postcode: '75004',
              city: 'Paris',
              country: 'France',
            },
          },
        ],
      });

      expect(results[0].label).toBe('10 Rue de Rivoli');
      expect(results[0].subtitle).toBe('75004 Paris, France');
    });

    it('renvoie une liste vide si la réponse est vide', () => {
      expect(normalizePhotonResponse({})).toEqual([]);
      expect(normalizePhotonResponse({ features: [] })).toEqual([]);
      expect(normalizePhotonResponse(null)).toEqual([]);
      expect(normalizePhotonResponse({ features: 'invalide' })).toEqual([]);
    });

    it('ignore les entrées malformées sans lever d’erreur', () => {
      const results = normalizePhotonResponse({
        features: [
          null,
          { geometry: { coordinates: [4.8, 45.7] }, properties: null },
          { geometry: { coordinates: [4.8, 45.7] }, properties: { name: 42, osm_id: 7, osm_type: 'N' } },
        ],
      });

      expect(results).toEqual([
        {
          id: 'photon:1:45.70000:4.80000',
          label: '45.70000, 4.80000',
          subtitle: null,
          lat: 45.7,
          lon: 4.8,
          type: null,
        },
        {
          id: 'photon:N:7',
          label: '45.70000, 4.80000',
          subtitle: null,
          lat: 45.7,
          lon: 4.8,
          type: null,
        },
      ]);
    });
  });

  describe('normalizeNominatimResponse', () => {
    it('normalise une réponse Nominatim avec adresse détaillée', () => {
      const results = normalizeNominatimResponse([
        {
          place_id: 456,
          name: 'Tour Eiffel',
          lat: '48.8583701',
          lon: '2.2944813',
          type: 'attraction',
          address: {
            house_number: '5',
            road: 'Avenue Anatole France',
            postcode: '75007',
            city: 'Paris',
            country: 'France',
          },
        },
      ]);

      expect(results).toEqual([
        {
          id: 'nominatim:456',
          label: 'Tour Eiffel',
          subtitle: '5 Avenue Anatole France, 75007 Paris, France',
          lat: 48.8583701,
          lon: 2.2944813,
          type: 'attraction',
        },
      ]);
    });

    it('se replie sur display_name si address est absent et ignore les entrées invalides', () => {
      const results = normalizeNominatimResponse([
        {
          place_id: 789,
          display_name: 'Grenoble, Isère, Auvergne-Rhône-Alpes, France',
          lat: '45.1885',
          lon: '5.7245',
          class: 'place',
        },
        {
          place_id: 790,
          display_name: 'Invalide',
          lat: 'abc',
          lon: '5.0',
        },
      ]);

      expect(results).toHaveLength(1);
      expect(results[0]).toEqual({
        id: 'nominatim:789',
        label: 'Grenoble',
        subtitle: 'Isère, Auvergne-Rhône-Alpes, France',
        lat: 45.1885,
        lon: 5.7245,
        type: 'place',
      });
    });

    it('ignore les entrées malformées et les coordonnées nulles sans lever d’erreur', () => {
      const results = normalizeNominatimResponse([
        null,
        { place_id: 1, name: 'Sans latitude', lat: null, lon: '2.3' },
        { place_id: 2, name: 123, lat: '48.85', lon: '2.35', address: 'invalide', type: 7 },
      ]);

      expect(results).toEqual([
        {
          id: 'nominatim:2',
          label: '48.85000, 2.35000',
          subtitle: null,
          lat: 48.85,
          lon: 2.35,
          type: null,
        },
      ]);
      expect(normalizeNominatimResponse('invalide')).toEqual([]);
    });
  });

  describe('Contrats d’appel HTTP et gestion des erreurs', () => {
    it('transmet User-Agent, lat, lon, lang et tronque à limit pour Photon', async () => {
      const fakeFetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          features: [
            { geometry: { coordinates: [4.8, 45.7] }, properties: { osm_id: 1, name: 'A' } },
            { geometry: { coordinates: [4.9, 45.8] }, properties: { osm_id: 2, name: 'B' } },
          ],
        }),
      } as Response);

      const adapter = new PhotonGeocodingAdapter('https://photon.example', 'LogPoseMap/test', 2000, fakeFetch);
      const results = await adapter.search({
        q: 'Lyon',
        limit: 1,
        lat: 45.76,
        lon: 4.83,
        lang: 'fr',
      });

      expect(results).toHaveLength(1);
      const [calledUrl, calledInit] = fakeFetch.mock.calls[0] as [string, RequestInit];
      const parsed = new URL(calledUrl);
      expect(parsed.pathname).toBe('/api');
      expect(parsed.searchParams.get('q')).toBe('Lyon');
      expect(parsed.searchParams.get('limit')).toBe('1');
      expect(parsed.searchParams.get('lat')).toBe('45.76');
      expect(parsed.searchParams.get('lon')).toBe('4.83');
      expect(parsed.searchParams.get('lang')).toBe('fr');
      expect((calledInit.headers as Record<string, string>)['User-Agent']).toBe('LogPoseMap/test');
    });

    it('transmet User-Agent et accept-language pour Nominatim', async () => {
      const fakeFetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => [],
      } as Response);

      const adapter = new NominatimGeocodingAdapter('https://nominatim.example', 'LogPoseMap/test', 2000, fakeFetch);
      await adapter.search({ q: 'Bordeaux', limit: 4, lang: 'fr' });

      const [calledUrl, calledInit] = fakeFetch.mock.calls[0] as [string, RequestInit];
      const parsed = new URL(calledUrl);
      expect(parsed.pathname).toBe('/search');
      expect(parsed.searchParams.get('format')).toBe('jsonv2');
      expect(parsed.searchParams.get('addressdetails')).toBe('1');
      expect(parsed.searchParams.get('accept-language')).toBe('fr');
      expect(parsed.searchParams.get('limit')).toBe('4');
      expect((calledInit.headers as Record<string, string>)['User-Agent']).toBe('LogPoseMap/test');
    });

    it('lève 502 Bad Gateway si Photon renvoie une erreur HTTP', async () => {
      const fakeFetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 503,
      } as Response);

      const adapter = new PhotonGeocodingAdapter('https://photon.example', 'LogPoseMap/test', 2000, fakeFetch);
      await expect(adapter.search({ q: 'Lyon', limit: 5, lang: 'fr' })).rejects.toBeInstanceOf(
        BadGatewayException,
      );
    });

    it('lève 502 Bad Gateway si le réseau échoue', async () => {
      const fakeFetch = jest.fn().mockRejectedValue(new TypeError('network down'));

      const adapter = new PhotonGeocodingAdapter('https://photon.example', 'LogPoseMap/test', 2000, fakeFetch);
      await expect(adapter.search({ q: 'Lyon', limit: 5, lang: 'fr' })).rejects.toBeInstanceOf(
        BadGatewayException,
      );
    });

    it('lève 504 Gateway Timeout en cas d’expiration', async () => {
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      const fakeFetch = jest.fn().mockRejectedValue(abortErr);

      const adapter = new NominatimGeocodingAdapter('https://nominatim.example', 'LogPoseMap/test', 50, fakeFetch);
      await expect(adapter.search({ q: 'Paris', limit: 5, lang: 'fr' })).rejects.toBeInstanceOf(
        GatewayTimeoutException,
      );
    });
  });
});
