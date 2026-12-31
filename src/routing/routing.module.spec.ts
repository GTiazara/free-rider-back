import 'reflect-metadata';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ValhallaRoutingAdapter } from './adapters/valhalla-routing.adapter';
import { RoutingModule } from './routing.module';
import { ROUTING_PROVIDER, type RoutingProvider } from './routing.types';

describe('RoutingModule (intégration DI)', () => {
  const originalEnv = process.env;

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('injecte ValhallaRoutingAdapter par défaut', async () => {
    delete process.env.ROUTING_PROVIDER;
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), RoutingModule],
    }).compile();

    const provider = moduleRef.get<RoutingProvider>(ROUTING_PROVIDER);
    expect(provider).toBeInstanceOf(ValhallaRoutingAdapter);
    expect(provider.name).toBe('valhalla');
    await moduleRef.close();
  });

  it('retombe sur ValhallaRoutingAdapter pour un fournisseur inconnu et une configuration personnalisée', async () => {
    process.env.ROUTING_PROVIDER = 'unknown-provider';
    process.env.ROUTING_BASE_URL = 'https://valhalla.example';
    process.env.ROUTING_USER_AGENT = 'LogPoseMap/Test';
    process.env.ROUTING_TIMEOUT_MS = '15000';

    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), RoutingModule],
    }).compile();

    const provider = moduleRef.get<RoutingProvider>(ROUTING_PROVIDER);
    expect(provider).toBeInstanceOf(ValhallaRoutingAdapter);
    expect(provider.name).toBe('valhalla');
    await moduleRef.close();
  });
});
