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
  traffic: false,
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
      turn_lanes: true,
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);

    expect(routes).toHaveLength(3);
    expect(routes.map(route => route.id)).toEqual(['primary', 'alternate-1', 'alternate-2']);
    expect(routes.every(route => route.profile === 'car')).toBe(true);
    expect(routes[0].distanceMeters).toBe(17407);
    expect(routes[0].steps).toEqual([]);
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

  it('transmet date_time pour le trafic sur les profils motorisés uniquement', async () => {
    const fixedNow = () => new Date(2026, 11, 31, 15, 7, 45);
    for (const [profile, expected] of [
      ['car', true],
      ['motorcycle', true],
      ['bicycle', false],
      ['pedestrian', false],
    ] as const) {
      const fetchMock = jest
        .fn()
        .mockResolvedValue(jsonResponse({ trip: makeTrip([shapeA], 5.615, 4128.555) }));
      const adapter = new ValhallaRoutingAdapter(
        'https://valhalla.example',
        'LogPoseMap/Test',
        8000,
        fetchMock,
        fixedNow,
      );

      await adapter.route({ ...defaultQuery, profile, traffic: true });

      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      if (expected) {
        expect(body.date_time).toEqual({ type: 1, value: '2026-12-31T15:07' });
      } else {
        expect(body.date_time).toBeUndefined();
      }
    }

    const fetchMock = jest
      .fn()
      .mockResolvedValue(jsonResponse({ trip: makeTrip([shapeA], 5.615, 4128.555) }));
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      fetchMock,
      fixedNow,
    );
    await adapter.route({ ...defaultQuery, profile: 'car', traffic: false });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).date_time).toBeUndefined();
  });

  it('normalise les manœuvres, instructions vocales, voies et indices multi-segments', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse({
        trip: {
          summary: { length: 1.4, time: 180 },
          legs: [
            {
              shape: encodePolyline([
                { lat: 45.75, lon: 4.83 },
                { lat: 45.76, lon: 4.84 },
                { lat: 45.77, lon: 4.85 },
              ]),
              maneuvers: [
                {
                  type: 1,
                  instruction: 'Prenez la direction du nord-est sur la rue de la République.',
                  verbal_pre_transition_instruction: 'Prenez la direction du nord-est.',
                  length: 0.6,
                  time: 50.4,
                  begin_shape_index: 0,
                  end_shape_index: 1,
                  street_names: ['Rue de la République'],
                  lanes: [{ directions: ['straight', 'right'], valid: true, active: false }],
                },
                {
                  type: 13,
                  instruction: 'Tournez à droite sur le cours Gambetta.',
                  verbal_pre_transition_instruction: 'Dans 100 mètres, tournez à droite.',
                  length: 0.8,
                  time: 129.6,
                  begin_shape_index: 1,
                  end_shape_index: 2,
                  roundabout_exit_count: 2,
                },
              ],
            },
            {
              shape: encodePolyline([
                { lat: 45.77, lon: 4.85 },
                { lat: 45.771, lon: 4.851 },
              ]),
              maneuvers: [
                {
                  type: 4,
                  instruction: 'Vous êtes arrivé à destination.',
                  verbal_post_transition_instruction: 'Vous êtes arrivé.',
                  length: 0.12,
                  time: 0,
                  begin_shape_index: 0,
                  end_shape_index: 1,
                },
              ],
            },
          ],
        },
      }),
    );
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      fetchMock,
    );

    const routes = await adapter.route({ ...defaultQuery, alternatives: 0 });

    expect(routes).toHaveLength(1);
    const route = routes[0];
    expect(route.geometry).toHaveLength(4);
    expect(route.steps).toHaveLength(3);
    expect(route.steps[0]).toMatchObject({
      index: 0,
      instruction: 'Prenez la direction du nord-est sur la rue de la République.',
      verbalInstruction: 'Prenez la direction du nord-est.',
      distanceMeters: 600,
      durationSeconds: 50,
      geometryIndex: 0,
      endGeometryIndex: 1,
      streetNames: ['Rue de la République'],
      maneuverType: 1,
      roundaboutExitCount: null,
    });
    expect(route.steps[0].lanes).toEqual([
      { directions: ['straight', 'right'], valid: true, active: false },
    ]);
    expect(route.steps[1]).toMatchObject({
      index: 1,
      instruction: 'Tournez à droite sur le cours Gambetta.',
      verbalInstruction: 'Dans 100 mètres, tournez à droite.',
      distanceMeters: 800,
      durationSeconds: 130,
      geometryIndex: 1,
      endGeometryIndex: 2,
      maneuverType: 13,
      roundaboutExitCount: 2,
    });
    expect(route.steps[2]).toMatchObject({
      index: 2,
      instruction: 'Vous êtes arrivé à destination.',
      verbalInstruction: 'Vous êtes arrivé.',
      geometryIndex: 2,
      endGeometryIndex: 3,
      maneuverType: 4,
    });
  });

  it('ignore les manœuvres malformées sans invalider l’itinéraire', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse({
        trip: {
          summary: { length: 1, time: 60 },
          legs: [
            {
              shape: encodePolyline(shapeA),
              maneuvers: [
                null,
                { type: 1, length: 0.2, time: 20 },
                {
                  type: 8,
                  instruction: 'Continuez tout droit.',
                  length: -1,
                  time: 'nope',
                  begin_shape_index: 0,
                  end_shape_index: 1,
                  street_names: ['Rue A', '', 42],
                  lanes: [{ directions: [], valid: true }, { directions: ['left'], valid: 'yes' }],
                },
              ],
            },
          ],
        },
      }),
    );
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      fetchMock,
    );

    const routes = await adapter.route(defaultQuery);

    expect(routes[0].steps).toHaveLength(1);
    expect(routes[0].steps[0]).toMatchObject({
      instruction: 'Continuez tout droit.',
      verbalInstruction: 'Continuez tout droit.',
      distanceMeters: 0,
      durationSeconds: 0,
      streetNames: ['Rue A'],
      lanes: [{ directions: ['left'], valid: false, active: false }],
    });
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

  it('enrichit les limitations de vitesse des étapes via trace_attributes pour les profils motorisés', async () => {
    const shape = encodePolyline([
      { lat: 45.75, lon: 4.83 },
      { lat: 45.76, lon: 4.84 },
      { lat: 45.77, lon: 4.85 },
    ]);
    const tripPayload = {
      trip: {
        summary: { length: 1.4, time: 180 },
        legs: [
          {
            shape,
            maneuvers: [
              {
                type: 1,
                instruction: 'Prenez la direction du nord-est.',
                length: 0.6,
                time: 50,
                begin_shape_index: 0,
                end_shape_index: 1,
              },
              {
                type: 13,
                instruction: 'Tournez à droite.',
                length: 0.8,
                time: 130,
                begin_shape_index: 1,
                end_shape_index: 2,
              },
            ],
          },
        ],
      },
    };
    const tracePayload = {
      edges: [
        { speed_limit: 30, begin_shape_index: 0, end_shape_index: 1 },
        { speed_limit: 50, begin_shape_index: 1, end_shape_index: 2 },
      ],
    };
    const fetchMock = jest.fn().mockImplementation((url: string) =>
      Promise.resolve(
        jsonResponse(url.endsWith('/trace_attributes') ? tracePayload : tripPayload),
      ),
    );
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example/',
      'LogPoseMap/Test',
      8000,
      fetchMock,
    );

    const routes = await adapter.route({ ...defaultQuery, profile: 'motorcycle', alternatives: 0 });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [traceUrl, traceInit] = fetchMock.mock.calls[1];
    expect(traceUrl).toBe('https://valhalla.example/trace_attributes');
    expect(traceInit.method).toBe('POST');
    const traceBody = JSON.parse(traceInit.body);
    expect(traceBody).toMatchObject({
      encoded_polyline: shape,
      costing: 'motorcycle',
      shape_match: 'map_snap',
    });
    expect(traceBody.filters.attributes).toEqual(
      expect.arrayContaining(['edge.speed_limit']),
    );
    expect(routes[0].steps.map(step => step.speedLimitKmh)).toEqual([30, 50]);
    expect(routes[0].speedLimits).toEqual([
      { startGeometryIndex: 0, endGeometryIndex: 1, speedLimitKmh: 30 },
      { startGeometryIndex: 1, endGeometryIndex: 2, speedLimitKmh: 50 },
    ]);
  });

  it('expose des portions de limite par arête, fusionne les arêtes contiguës et ignore les trous', async () => {
    const shape = encodePolyline([
      { lat: 45.75, lon: 4.83 },
      { lat: 45.76, lon: 4.84 },
      { lat: 45.77, lon: 4.85 },
      { lat: 45.78, lon: 4.86 },
    ]);
    const tripPayload = {
      trip: {
        summary: { length: 3, time: 260 },
        legs: [
          {
            shape,
            maneuvers: [
              {
                type: 1,
                instruction: 'Continuez tout droit.',
                length: 3,
                time: 260,
                begin_shape_index: 0,
                end_shape_index: 3,
              },
            ],
          },
        ],
      },
    };
    const tracePayload = {
      edges: [
        { speed_limit: 30, begin_shape_index: 0, end_shape_index: 1 },
        { speed_limit: 30, begin_shape_index: 1, end_shape_index: 2 },
        { speed_limit: null, begin_shape_index: 2, end_shape_index: 3 },
      ],
    };
    const fetchMock = jest.fn().mockImplementation((url: string) =>
      Promise.resolve(
        jsonResponse(url.endsWith('/trace_attributes') ? tracePayload : tripPayload),
      ),
    );
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      fetchMock,
    );

    const routes = await adapter.route({ ...defaultQuery, profile: 'car', alternatives: 0 });

    expect(routes[0].speedLimits).toEqual([
      { startGeometryIndex: 0, endGeometryIndex: 2, speedLimitKmh: 30 },
    ]);
    expect(routes[0].steps[0].speedLimitKmh).toBe(30);
  });

  it('laisse speedLimitKmh null si trace_attributes échoue ou renvoie des limits invalides', async () => {
    const shape = encodePolyline(shapeA);
    const tripPayload = {
      trip: {
        summary: { length: 1.4, time: 180 },
        legs: [
          {
            shape,
            maneuvers: [
              {
                type: 1,
                instruction: 'Continuez tout droit.',
                length: 1.4,
                time: 180,
                begin_shape_index: 0,
                end_shape_index: 1,
              },
            ],
          },
        ],
      },
    };
    const failingFetch = jest.fn().mockImplementation((url: string) =>
      url.endsWith('/trace_attributes')
        ? Promise.reject(new TypeError('trace down'))
        : Promise.resolve(jsonResponse(tripPayload)),
    );
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      failingFetch,
    );

    const routes = await adapter.route({ ...defaultQuery, alternatives: 0 });
    expect(routes[0].steps[0].speedLimitKmh).toBeNull();

    const invalidFetch = jest.fn().mockImplementation((url: string) =>
      Promise.resolve(
        jsonResponse(
          url.endsWith('/trace_attributes')
            ? {
                edges: [
                  { speed_limit: 'fast', begin_shape_index: 0, end_shape_index: 1 },
                  { speed_limit: 900, begin_shape_index: 0, end_shape_index: 1 },
                ],
              }
            : tripPayload,
        ),
      ),
    );
    const invalidAdapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      invalidFetch,
    );
    const invalidRoutes = await invalidAdapter.route({ ...defaultQuery, alternatives: 0 });
    expect(invalidRoutes[0].steps[0].speedLimitKmh).toBeNull();
  });

  it('n’appelle pas trace_attributes pour un profil non motorisé', async () => {
    const shape = encodePolyline(shapeA);
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse({
        trip: {
          summary: { length: 1, time: 300 },
          legs: [
            {
              shape,
              maneuvers: [
                {
                  type: 1,
                  instruction: 'Continuez tout droit.',
                  length: 1,
                  time: 300,
                  begin_shape_index: 0,
                  end_shape_index: 1,
                },
              ],
            },
          ],
        },
      }),
    );
    const adapter = new ValhallaRoutingAdapter(
      'https://valhalla.example',
      'LogPoseMap/Test',
      8000,
      fetchMock,
    );

    const routes = await adapter.route({
      ...defaultQuery,
      profile: 'bicycle',
      alternatives: 0,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(routes[0].steps[0].speedLimitKmh).toBeNull();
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
