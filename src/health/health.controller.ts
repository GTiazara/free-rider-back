import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_VERSION } from '../config/appVersion';

@Controller('health')
export class HealthController {
  constructor(private readonly config: ConfigService) {}

  @Get()
  getHealth() {
    const provider = (this.config.get<string>('GEOCODING_PROVIDER') ?? 'photon').toLowerCase();
    return {
      status: 'ok',
      service: 'logposemap-back',
      version: APP_VERSION,
      geocodingProvider: provider === 'nominatim' ? 'nominatim' : 'photon',
      routingProvider: 'valhalla',
    };
  }
}
