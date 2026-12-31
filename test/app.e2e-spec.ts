import 'reflect-metadata';
import { BadGatewayException, GatewayTimeoutException, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { SafeExceptionFilter } from '../src/common/filters/safe-exception.filter';
import { createValidationPipe } from '../src/common/pipes/validation-pipe.factory';
import { GEOCODING_PROVIDER, type GeocodingProvider } from '../src/geocoding/geocoding.types';

describe('API LogPoseMap (e2e)', () => {
  let app: INestApplication;
  const mockProvider: jest.Mocked<GeocodingProvider> = {
    name: 'photon',
    search: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(GEOCODING_PROVIDER)
      .useValue(mockProvider)
      .compile();

    app = moduleRef.createNestApplication();
    app.enableCors({ origin: ['http://localhost:8080'], methods: ['GET', 'HEAD', 'OPTIONS'] });
    app.useGlobalPipes(createValidationPipe());
    app.useGlobalFilters(new SafeExceptionFilter());
    await app.init();
  });

  beforeEach(() => {
    jest.resetAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health renvoie 200 avec le statut et la version', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      service: 'logposemap-back',
      version: '0.1.0',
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

  it('renvoie 404 sans trace technique sur route inexistante', async () => {
    const res = await request(app.getHttpServer()).get('/route-inexistante').expect(404);
    expect(res.body.statusCode).toBe(404);
    expect(res.body.stack).toBeUndefined();
  });
});
