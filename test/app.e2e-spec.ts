import 'reflect-metadata';
import {
  BadGatewayException,
  GatewayTimeoutException,
  UnprocessableEntityException,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { TtlCache } from '../src/common/cache/ttl-cache';
import { APP_VERSION } from '../src/config/appVersion';
import { SafeExceptionFilter } from '../src/common/filters/safe-exception.filter';
import { createValidationPipe } from '../src/common/pipes/validation-pipe.factory';
import { GEOCODING_CACHE } from '../src/geocoding/geocoding.service';
import {
  GEOCODING_PROVIDER,
  type GeocodingProvider,
  type GeocodingSearchResponse,
} from '../src/geocoding/geocoding.types';
import { ROUTING_CACHE } from '../src/routing/routing.service';
import {
  ROUTING_BAD_GATEWAY_MESSAGE,
  ROUTING_NO_ROUTE_MESSAGE,
  ROUTING_TIMEOUT_MESSAGE,
} from '../src/routing/adapters/valhalla-routing.adapter';
import {
  ROUTING_PROVIDER,
  type RouteOption,
  type RoutingProvider,
  type RoutingResponse,
} from '../src/routing/routing.types';

describe('API LogPoseMap (e2e)', () => {
  let app: INestApplication;
  const mockProvider: jest.Mocked<GeocodingProvider> = {
    name: 'photon',
    search: jest.fn(),
  };
  const mockRoutingProvider: jest.Mocked<RoutingProvider> = {
    name: 'valhalla',
    route: jest.fn(),
  };
  const routingCache = new TtlCache<string, RoutingResponse>({
    ttlMs: 30_000,
    maxEntries: 200,
  });
  const geocodingCache = new TtlCache<string, GeocodingSearchResponse>({
    ttlMs: 60_000,
    maxEntries: 500,
  });

  const primaryRoute: RouteOption = {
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

  const alternateRoute: RouteOption = {
    id: 'alternate-1',
    profile: 'car',
    distanceMeters: 10566,
    durationSeconds: 1549,
    geometry: [
      { lat: 45.7578, lon: 4.832 },
      { lat: 45.765, lon: 4.86 },
    ],
    steps: [],
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(GEOCODING_PROVIDER)
      .useValue(mockProvider)
      .overrideProvider(ROUTING_PROVIDER)
      .useValue(mockRoutingProvider)
      .overrideProvider(ROUTING_CACHE)
      .useValue(routingCache)
      .overrideProvider(GEOCODING_CACHE)
      .useValue(geocodingCache)
      .compile();

    app = moduleRef.createNestApplication();
    app.enableCors({ origin: ['http://localhost:8080'], methods: ['GET', 'HEAD', 'OPTIONS'] });
    app.useGlobalPipes(createValidationPipe());
    app.useGlobalFilters(new SafeExceptionFilter());
    await app.init();
  });

  beforeEach(() => {
    jest.resetAllMocks();
    routingCache.clear();
    geocodingCache.clear();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health renvoie 200 avec le statut, la version et les fournisseurs', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toEqual({
      status: 'ok',
      service: 'logposemap-back',
      version: APP_VERSION,
      geocodingProvider: 'photon',
      routingProvider: 'valhalla',
    });
  });

  it('GET /health autorise l’origine CORS configurée', async () => {
    const res = await request(app.getHttpServer())
      .get('/health')
      .set('Origin', 'http://localhost:8080')
      .expect(200);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:8080');
  });

  it('GET /geocoding/search renvoie 200 avec les lieux normalisés et transmet lat/lon/lang', async () => {
    mockProvider.search.mockResolvedValue([
      {
        id: 'photon:N:1',
        label: 'Lyon',
        subtitle: 'Auvergne-Rhône-Alpes, France',
        lat: 45.7578,
        lon: 4.832,
        type: 'city',
      },
    ]);

    const res = await request(app.getHttpServer())
      .get('/geocoding/search?q=Lyon&limit=5&lat=45.76&lon=4.83&lang=fr')
      .expect(200);

    expect(res.body).toEqual({
      results: [
        {
          id: 'photon:N:1',
          label: 'Lyon',
          subtitle: 'Auvergne-Rhône-Alpes, France',
          lat: 45.7578,
          lon: 4.832,
          type: 'city',
        },
      ],
    });
    expect(mockProvider.search).toHaveBeenCalledWith({
      q: 'Lyon',
      limit: 5,
      lat: 45.76,
      lon: 4.83,
      lang: 'fr',
    });
  });

  it('GET /geocoding/search renvoie une liste vide sans erreur si aucun résultat', async () => {
    mockProvider.search.mockResolvedValue([]);
    const res = await request(app.getHttpServer())
      .get('/geocoding/search?q=zzzzzz&limit=1')
      .expect(200);
    expect(res.body).toEqual({ results: [] });
  });

  it('GET /geocoding/search accepte les bornes limit=1 et limit=10', async () => {
    mockProvider.search.mockResolvedValue([]);
    await request(app.getHttpServer()).get('/geocoding/search?q=Lyon&limit=1').expect(200);
    await request(app.getHttpServer()).get('/geocoding/search?q=Lyon&limit=10').expect(200);
  });

  it('GET /geocoding/search renvoie 400 pour paramètres invalides', async () => {
    await request(app.getHttpServer()).get('/geocoding/search').expect(400);
    await request(app.getHttpServer()).get('/geocoding/search?q=ab').expect(400);
    await request(app.getHttpServer()).get('/geocoding/search?q=Lyon&limit=0').expect(400);
    await request(app.getHttpServer()).get('/geocoding/search?q=Lyon&limit=15').expect(400);
    await request(app.getHttpServer()).get('/geocoding/search?q=Lyon&lat=100').expect(400);
    await request(app.getHttpServer()).get('/geocoding/search?q=Lyon&lon=200').expect(400);
    await request(app.getHttpServer()).get('/geocoding/search?q=Lyon&lang=fra').expect(400);
  });

  it('GET /geocoding/search renvoie 502 sans trace interne si le fournisseur échoue', async () => {
    mockProvider.search.mockRejectedValue(
      new BadGatewayException('Le service de recherche d’adresses est temporairement indisponible.'),
    );

    const res = await request(app.getHttpServer()).get('/geocoding/search?q=Lyon').expect(502);
    expect(res.body).toEqual({
      statusCode: 502,
      message: 'Le service de recherche d’adresses est temporairement indisponible.',
    });
    expect(res.body.stack).toBeUndefined();
  });

  it('GET /geocoding/search renvoie 504 si le fournisseur expire', async () => {
    mockProvider.search.mockRejectedValue(
      new GatewayTimeoutException('Le service de recherche d’adresses a mis trop de temps à répondre.'),
    );

    const res = await request(app.getHttpServer()).get('/geocoding/search?q=Lyon').expect(504);
    expect(res.body.statusCode).toBe(504);
  });

  it('GET /geocoding/search renvoie 500 sans fuite technique sur erreur imprévue', async () => {
    const consoleErr = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockProvider.search.mockRejectedValue(new Error('INTERNAL_SECRET_TRACE'));

    const res = await request(app.getHttpServer()).get('/geocoding/search?q=Lyon').expect(500);
    expect(res.body).toEqual({
      statusCode: 500,
      message: 'Erreur interne du serveur.',
    });
    expect(JSON.stringify(res.body)).not.toContain('INTERNAL_SECRET_TRACE');
    consoleErr.mockRestore();
  });

  it('GET /routing/route renvoie 200 avec les itinéraires normalisés et transmet la requête', async () => {
    mockRoutingProvider.route.mockResolvedValue([primaryRoute, alternateRoute]);

    const res = await request(app.getHttpServer())
      .get(
        '/routing/route?fromLat=45.7578&fromLon=4.832&toLat=45.7719&toLon=4.8902&profile=car&alternatives=2',
      )
      .expect(200);

    expect(res.body).toEqual({ routes: [primaryRoute, alternateRoute] });
    expect(mockRoutingProvider.route).toHaveBeenCalledWith({
      from: { lat: 45.7578, lon: 4.832 },
      to: { lat: 45.7719, lon: 4.8902 },
      profile: 'car',
      alternatives: 2,
      avoidHighways: false,
      avoidTolls: false,
      avoidFerries: false,
      traffic: false,
    });
  });

  it('GET /routing/route applique profile=car et alternatives=2 par défaut', async () => {
    mockRoutingProvider.route.mockResolvedValue([primaryRoute]);

    const res = await request(app.getHttpServer())
      .get('/routing/route?fromLat=48.8566&fromLon=2.3522&toLat=45.764&toLon=4.8357')
      .expect(200);

    expect(res.body).toEqual({ routes: [primaryRoute] });
    expect(mockRoutingProvider.route).toHaveBeenCalledWith({
      from: { lat: 48.8566, lon: 2.3522 },
      to: { lat: 45.764, lon: 4.8357 },
      profile: 'car',
      alternatives: 2,
      avoidHighways: false,
      avoidTolls: false,
      avoidFerries: false,
      traffic: false,
    });
  });

  it('GET /routing/route transmet les options d’évitement booléennes', async () => {
    mockRoutingProvider.route.mockResolvedValue([primaryRoute]);

    await request(app.getHttpServer())
      .get(
        '/routing/route?fromLat=45.7578&fromLon=4.832&toLat=45.7719&toLon=4.8902&avoidHighways=true&avoidTolls=FALSE&avoidFerries=true',
      )
      .expect(200);

    expect(mockRoutingProvider.route).toHaveBeenCalledWith(
      expect.objectContaining({
        avoidHighways: true,
        avoidTolls: false,
        avoidFerries: true,
      }),
    );
  });

  it('GET /routing/route transmet l’option de trafic booléenne', async () => {
    mockRoutingProvider.route.mockResolvedValue([primaryRoute]);

    await request(app.getHttpServer())
      .get(
        '/routing/route?fromLat=45.7578&fromLon=4.832&toLat=45.7719&toLon=4.8902&traffic=TRUE',
      )
      .expect(200);

    expect(mockRoutingProvider.route).toHaveBeenCalledWith(
      expect.objectContaining({ traffic: true }),
    );
  });

  it('GET /routing/route respecte un profil et une borne alternatives=0', async () => {
    const bicycleRoute: RouteOption = { ...primaryRoute, profile: 'bicycle' };
    mockRoutingProvider.route.mockResolvedValue([bicycleRoute]);

    const res = await request(app.getHttpServer())
      .get(
        '/routing/route?fromLat=45.7578&fromLon=4.832&toLat=45.7719&toLon=4.8902&profile=Bicycle&alternatives=0',
      )
      .expect(200);

    expect(res.body.routes[0].profile).toBe('bicycle');
    expect(mockRoutingProvider.route).toHaveBeenCalledWith(
      expect.objectContaining({ profile: 'bicycle', alternatives: 0 }),
    );
  });

  it('GET /routing/route renvoie 400 pour des paramètres absents ou invalides sans appeler le fournisseur', async () => {
    const invalidQueries = [
      '/routing/route',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77',
      '/routing/route?fromLat=&fromLon=4.83&toLat=45.77&toLon=4.89',
      '/routing/route?fromLat=91&fromLon=4.83&toLat=45.77&toLon=4.89',
      '/routing/route?fromLat=45.75&fromLon=181&toLat=45.77&toLon=4.89',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=-91&toLon=4.89',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=abc',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=4.89&profile=truck',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=4.89&alternatives=3',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=4.89&alternatives=-1',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=4.89&alternatives=1.5',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=4.89&alternatives=',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=4.89&avoidHighways=',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=4.89&avoidHighways=1',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=4.89&avoidTolls=0',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=4.89&avoidFerries=abc',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=4.89&avoidFerries=yes',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=4.89&traffic=',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=4.89&traffic=1',
      '/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=4.89&traffic=yes',
    ];

    for (const query of invalidQueries) {
      const res = await request(app.getHttpServer()).get(query).expect(400);
      expect(res.body.statusCode).toBe(400);
    }
    expect(mockRoutingProvider.route).not.toHaveBeenCalled();
  });

  it('GET /routing/route renvoie 422 sans trace interne si aucun itinéraire n’est trouvé', async () => {
    mockRoutingProvider.route.mockRejectedValue(
      new UnprocessableEntityException(ROUTING_NO_ROUTE_MESSAGE),
    );

    const res = await request(app.getHttpServer())
      .get('/routing/route?fromLat=0&fromLon=-140&toLat=45.77&toLon=4.89')
      .expect(422);

    expect(res.body).toEqual({ statusCode: 422, message: ROUTING_NO_ROUTE_MESSAGE });
    expect(JSON.stringify(res.body)).not.toContain('error_code');
    expect(res.body.stack).toBeUndefined();
  });

  it('GET /routing/route renvoie 502 sans fuite technique si le fournisseur échoue', async () => {
    mockRoutingProvider.route.mockRejectedValue(
      new BadGatewayException(ROUTING_BAD_GATEWAY_MESSAGE),
    );

    const res = await request(app.getHttpServer())
      .get('/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=4.89')
      .expect(502);

    expect(res.body).toEqual({ statusCode: 502, message: ROUTING_BAD_GATEWAY_MESSAGE });
    expect(res.body.stack).toBeUndefined();
  });

  it('GET /routing/route renvoie 504 si le fournisseur expire', async () => {
    mockRoutingProvider.route.mockRejectedValue(
      new GatewayTimeoutException(ROUTING_TIMEOUT_MESSAGE),
    );

    const res = await request(app.getHttpServer())
      .get('/routing/route?fromLat=45.75&fromLon=4.83&toLat=45.77&toLon=4.89')
      .expect(504);

    expect(res.body).toEqual({ statusCode: 504, message: ROUTING_TIMEOUT_MESSAGE });
  });

  it('GET /routing/route sert deux requêtes identiques depuis le cache TTL (un seul appel fournisseur)', async () => {
    mockRoutingProvider.route.mockResolvedValue([primaryRoute]);
    const url =
      '/routing/route?fromLat=45.7578&fromLon=4.832&toLat=45.7719&toLon=4.8902&profile=car&alternatives=2&avoidTolls=true';

    const first = await request(app.getHttpServer()).get(url).expect(200);
    const second = await request(app.getHttpServer()).get(url).expect(200);

    expect(second.body).toEqual(first.body);
    expect(first.body).toEqual({ routes: [primaryRoute] });
    expect(mockRoutingProvider.route).toHaveBeenCalledTimes(1);

    // Une variation de paramètre produit une nouvelle clé et rappelle le fournisseur.
    await request(app.getHttpServer())
      .get(`${url}&avoidFerries=true`)
      .expect(200);
    expect(mockRoutingProvider.route).toHaveBeenCalledTimes(2);
  });

  it('GET /geocoding/search sert deux recherches identiques depuis le cache TTL (un seul appel fournisseur)', async () => {
    mockProvider.search.mockResolvedValue([
      {
        id: 'photon:N:1',
        label: 'Lyon',
        subtitle: 'Auvergne-Rhône-Alpes, France',
        lat: 45.7578,
        lon: 4.832,
        type: 'city',
      },
    ]);
    const url = '/geocoding/search?q=Lyon&limit=5&lat=45.76&lon=4.83&lang=fr';

    const first = await request(app.getHttpServer()).get(url).expect(200);
    const second = await request(app.getHttpServer()).get(url).expect(200);

    expect(second.body).toEqual(first.body);
    expect(first.body.results).toHaveLength(1);
    expect(mockProvider.search).toHaveBeenCalledTimes(1);

    await request(app.getHttpServer())
      .get('/geocoding/search?q=Lyon&limit=8&lat=45.76&lon=4.83&lang=fr')
      .expect(200);
    expect(mockProvider.search).toHaveBeenCalledTimes(2);
  });

  it('renvoie 404 sans trace technique sur route inexistante', async () => {
    const res = await request(app.getHttpServer()).get('/route-inexistante').expect(404);
    expect(res.body.statusCode).toBe(404);
    expect(res.body.stack).toBeUndefined();
  });
});
