import { ConfigService } from '@nestjs/config';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('retourne photon par défaut', () => {
    const controller = new HealthController(new ConfigService({}));
    expect(controller.getHealth()).toEqual({
      status: 'ok',
      service: 'logposemap-back',
      version: '0.1.0',
      geocodingProvider: 'photon',
    });
  });

  it('retourne nominatim si configuré (insensible à la casse)', () => {
    const controller = new HealthController(
      new ConfigService({ GEOCODING_PROVIDER: 'Nominatim' }),
    );
    expect(controller.getHealth().geocodingProvider).toBe('nominatim');
  });

  it('retombe sur photon pour une valeur inconnue', () => {
    const controller = new HealthController(
      new ConfigService({ GEOCODING_PROVIDER: 'unknown' }),
    );
    expect(controller.getHealth().geocodingProvider).toBe('photon');
  });
});
