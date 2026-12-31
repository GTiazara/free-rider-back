import {
  BadGatewayException,
  GatewayTimeoutException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { decodePolyline } from '../polyline';
import type { RouteProfile, RoutingPoint, RoutingQuery } from '../routing.types';
import {
  buildValhallaCostingOptions,
  normalizeValhallaResponse,
  ROUTING_BAD_GATEWAY_MESSAGE,
  ROUTING_NO_ROUTE_MESSAGE,
  ROUTING_TIMEOUT_MESSAGE,
  ValhallaRoutingAdapter,
} from './valhalla-routing.adapter';

function encodeSigned(value: number): string {
  let v = value < 0 ? ~(value << 1) : value << 1;
  let out = '';
  while (v >= 0x20) {
    out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
    v >>= 5;
  }
  out += String.fromCharCode(v + 63);
  return out;
}

function encodePolyline(points: RoutingPoint[], precision = 6): string {
  const factor = 10 ** precision;
  let lastLat = 0;
  let lastLon = 0;
  let out = '';
  for (const point of points) {
    const lat = Math.round(point.lat * factor);
    const lon = Math.round(point.lon * factor);
    out += encodeSigned(lat - lastLat) + encodeSigned(lon - lastLon);
    lastLat = lat;
    lastLon = lon;
  }
  return out;
}

function makeTrip(points: RoutingPoint[][], lengthKm: number, timeSeconds: number) {
  return {
    summary: { length: lengthKm, time: timeSeconds },
    legs: points.map(shape => ({ shape: encodePolyline(shape) })),
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

const defaultQuery: RoutingQuery = {
  from: { lat: 45.7578, lon: 4.832 },
  to: { lat: 45.7719, lon: 4.8902 },
  profile: 'car',
  alternatives: 2,
  avoidHighways: false,
  avoidTolls: false,
  avoidFerries: false,
};

const shapeA: RoutingPoint[] = [
  { lat: 45.7578, lon: 4.832 },
  { lat: 45.7719, lon: 4.8902 },
];

describe('ValhallaRoutingAdapter', () => {
  it('envoie la requête Valhalla attendue et normalise le trajet et ses alternatives', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse({
        trip: makeTrip([shapeA], 17.407, 1565.115),
        alternates: [
          { trip: makeTrip([[shapeA[0], { lat: 45.765, lon: 4.86 }]], 10.566, 1548.893) },
          { trip: makeTrip([[shapeA[0], { lat: 45.76, lon: 4.85 }]], 7.238, 1430.343) },
          { trip: makeTrip([[shapeA[0], shapeA[1]]], 99.9, 9999) },
        ],
      }),
    );
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example/',
      'LogPoseMap/Test',
      8000,
      fetchMock,
    );

    const routes = await adapter.route(defaultQuery);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://valhalla.example/route');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'LogPoseMap/Test',
    });
    expect(JSON.parse(init.body)).toEqual({
      locations: [
        { lat: 45.7578, lon: 4.832 },
        { lat: 45.7719, lon: 4.8902 },
      ],
      costing: 'auto',
      alternates: 2,
      units: 'kilometers',
      language: 'fr-FR',
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);

    expect(routes).toHaveLength(3);
    expect(routes.map(route => route.id)).toEqual(['primary', 'alternate-1', 'alternate-2']);
    expect(routes.every(route => route.profile === 'car')).toBe(true);
    expect(routes[0].distanceMeters).toBe(17407);
    expect(routes[0].durationSeconds).toBe(1565);
    expect(routes[0].geometry).toHaveLength(2);
    expect(routes[0].geometry[0].lat).toBeCloseTo(45.7578, 6);
    expect(routes[0].geometry[1].lon).toBeCloseTo(4.8902, 6);
    expect(routes[1].distanceMeters).toBe(10566);
    expect(routes[2].durationSeconds).toBe(1430);
  });

  it.each([
    ['car', 'auto'],
    ['motorcycle', 'motorcycle'],
    ['bicycle', 'bicycle'],
    ['pedestrian', 'pedestrian'],
  ] as const)('mappe le profil %s vers le costing Valhalla %s', async (profile, costing) => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(jsonResponse({ trip: makeTrip([shapeA], 5.615, 4128.555) }));
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      fetchMock,
    );

    const routes = await adapter.route({ ...defaultQuery, profile, alternatives: 0 });

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.costing).toBe(costing);
    expect(body.alternates).toBe(0);
    expect(routes).toHaveLength(1);
    expect(routes[0].profile).toBe(profile as RouteProfile);
    expect(routes[0].distanceMeters).toBe(5615);
    expect(routes[0].durationSeconds).toBe(4129);
  });

  it('transmet les options d’évitement Valhalla pour la voiture et la moto', async () => {
    const avoidAll = {
      avoidHighways: true,
      avoidTolls: true,
      avoidFerries: true,
    };

    for (const [profile, costing] of [
      ['car', 'auto'],
      ['motorcycle', 'motorcycle'],
    ] as const) {
      const fetchMock = jest
        .fn()
        .mockResolvedValue(jsonResponse({ trip: makeTrip([shapeA], 5.615, 4128.555) }));
      const adapter = new ValhallaRoutingAdapter(
        'https://valhalla.example',
        'LogPoseMap/Test',
        8000,
        fetchMock,
      );

      await adapter.route({ ...defaultQuery, ...avoidAll, profile });

      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(body.costing).toBe(costing);
      expect(body.costing_options).toEqual({
        [costing]: { use_highways: 0, use_tolls: 0, use_ferry: 0 },
      });
    }
  });

  it('ne transmet que use_ferry pour le vélo et le piéton', async () => {
    const avoidAll = {
      avoidHighways: true,
      avoidTolls: true,
      avoidFerries: true,
    };

    for (const profile of ['bicycle', 'pedestrian'] as const) {
      const fetchMock = jest
        .fn()
        .mockResolvedValue(jsonResponse({ trip: makeTrip([shapeA], 5.615, 4128.555) }));
      const adapter = new ValhallaRoutingAdapter(
        'https://valhalla.example',
        'LogPoseMap/Test',
        8000,
        fetchMock,
      );

      await adapter.route({ ...defaultQuery, ...avoidAll, profile });

      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(body.costing).toBe(profile);
      expect(body.costing_options).toEqual({ [profile]: { use_ferry: 0 } });
    }
  });

  it('n’ajoute que les options actives et omet costing_options sans évitement', () => {
    expect(
      buildValhallaCostingOptions('car', {
        avoidHighways: false,
        avoidTolls: true,
        avoidFerries: false,
      }),
    ).toEqual({ use_tolls: 0 });
    expect(
      buildValhallaCostingOptions('car', {
        avoidHighways: false,
        avoidTolls: false,
        avoidFerries: false,
      }),
    ).toBeUndefined();
    expect(
      buildValhallaCostingOptions('bicycle', {
        avoidHighways: true,
        avoidTolls: true,
        avoidFerries: false,
      }),
    ).toBeUndefined();
  });

  it('concatène les segments et supprime les points de jonction dupliqués', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse({
        trip: makeTrip(
          [
            [
              { lat: 45.75, lon: 4.83 },
              { lat: 45.76, lon: 4.84 },
            ],
            [
              { lat: 45.76, lon: 4.84 },
              { lat: 45.77, lon: 4.85 },
            ],
          ],
          3.2,
          600,
        ),
      }),
    );
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      fetchMock,
    );

    const routes = await adapter.route(defaultQuery);

    expect(routes).toHaveLength(1);
    expect(routes[0].geometry).toHaveLength(3);
    expect(routes[0].geometry.map(point => point.lat)).toEqual([45.75, 45.76, 45.77]);
  });

  it('ignore les alternatives malformées sans invalider l’itinéraire principal', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse({
        trip: makeTrip([shapeA], 17.4, 1565),
        alternates: [
          null,
          { trip: { summary: { length: 1, time: 1 }, legs: [] } },
          { trip: makeTrip([[shapeA[0], { lat: 45.76, lon: 4.85 }]], 8.1, 1200) },
        ],
      }),
    );
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      fetchMock,
    );

    const routes = await adapter.route(defaultQuery);

    expect(routes.map(route => route.id)).toEqual(['primary', 'alternate-1']);
    expect(routes[1].distanceMeters).toBe(8100);
  });

  it('ne renvoie que l’itinéraire principal quand alternatives=0', () => {
    const routes = normalizeValhallaResponse(
      {
        trip: makeTrip([shapeA], 17.4, 1565),
        alternates: [{ trip: makeTrip([shapeA], 8.1, 1200) }],
      },
      'car',
      0,
    );
    expect(routes).toHaveLength(1);
    expect(routes[0].id).toBe('primary');
  });

  it('rejette une réponse 200 malformée en 502', async () => {
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      jest.fn().mockResolvedValue(jsonResponse({ trip: { summary: {}, legs: [] } })),
    );

    await expect(adapter.route(defaultQuery)).rejects.toMatchObject({
      constructor: BadGatewayException,
      message: ROUTING_BAD_GATEWAY_MESSAGE,
    });
  });

  it('rejette un JSON illisible en 502', async () => {
    const badResponse = {
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected token');
      },
    } as unknown as Response;
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      jest.fn().mockResolvedValue(badResponse),
    );

    await expect(adapter.route(defaultQuery)).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('mappe une erreur cliente Valhalla (aucun itinéraire) en 422', async () => {
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      jest.fn().mockResolvedValue(
        jsonResponse(
          {
            error_code: 154,
            error: 'Path distance exceeds the max distance limit',
            status_code: 400,
          },
          400,
        ),
      ),
    );

    await expect(adapter.route(defaultQuery)).rejects.toMatchObject({
      constructor: UnprocessableEntityException,
      message: ROUTING_NO_ROUTE_MESSAGE,
    });
  });

  it.each([429, 500, 503])('mappe le statut fournisseur %s en 502', async status => {
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      jest.fn().mockResolvedValue(jsonResponse({ error: 'secret' }, status)),
    );

    await expect(adapter.route(defaultQuery)).rejects.toMatchObject({
      constructor: BadGatewayException,
      message: ROUTING_BAD_GATEWAY_MESSAGE,
    });
  });

  it('mappe un timeout (abandon) en 504', async () => {
    const fetchMock = jest.fn().mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            const error = new Error('The operation was aborted');
            error.name = 'AbortError';
            reject(error);
          });
        }),
    );
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      10,
      fetchMock,
    );

    await expect(adapter.route(defaultQuery)).rejects.toMatchObject({
      constructor: GatewayTimeoutException,
      message: ROUTING_TIMEOUT_MESSAGE,
    });
  });

  it('mappe le statut 408 du fournisseur en 504', async () => {
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      jest.fn().mockResolvedValue(jsonResponse({}, 408)),
    );

    await expect(adapter.route(defaultQuery)).rejects.toMatchObject({
      constructor: GatewayTimeoutException,
      message: ROUTING_TIMEOUT_MESSAGE,
    });
  });

  it('mappe une erreur réseau en 502', async () => {
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      jest.fn().mockRejectedValue(new TypeError('fetch failed')),
    );

    await expect(adapter.route(defaultQuery)).rejects.toMatchObject({
      constructor: BadGatewayException,
      message: ROUTING_BAD_GATEWAY_MESSAGE,
    });
  });
});

describe('decodePolyline (utilisé par l’adaptateur)', () => {
  it('décode une polyligne Valhalla de précision 6', () => {
    const points = decodePolyline(encodePolyline(shapeA), 6);
    expect(points).toHaveLength(2);
    expect(points[1].lat).toBeCloseTo(45.7719, 6);
    expect(points[1].lon).toBeCloseTo(4.8902, 6);
  });
});
