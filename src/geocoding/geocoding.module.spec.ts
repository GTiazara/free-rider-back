import 'reflect-metadata';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { NominatimGeocodingAdapter } from './adapters/nominatim-geocoding.adapter';
import { PhotonGeocodingAdapter } from './adapters/photon-geocoding.adapter';
import { GeocodingModule } from './geocoding.module';
import { GEOCODING_PROVIDER, type GeocodingProvider } from './geocoding.types';

describe('GeocodingModule (intégration DI)', () => {
  const originalEnv = process.env;

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('injecte PhotonGeocodingAdapter par défaut', async () => {
    delete process.env.GEOCODING_PROVIDER;
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), GeocodingModule],
    }).compile();

    const provider = moduleRef.get<GeocodingProvider>(GEOCODING_PROVIDER);
    expect(provider).toBeInstanceOf(PhotonGeocodingAdapter);
    expect(provider.name).toBe('photon');
    await moduleRef.close();
  });

  it('injecte NominatimGeocodingAdapter quand GEOCODING_PROVIDER=nominatim', async () => {
    process.env.GEOCODING_PROVIDER = 'nominatim';
    process.env.GEOCODING_BASE_URL = 'https://nominatim.example';
    process.env.GEOCODING_USER_AGENT = 'LogPoseMap/Test';

    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), GeocodingModule],
    }).compile();

    const provider = moduleRef.get<GeocodingProvider>(GEOCODING_PROVIDER);
    expect(provider).toBeInstanceOf(NominatimGeocodingAdapter);
    expect(provider.name).toBe('nominatim');
    await moduleRef.close();
  });
});
