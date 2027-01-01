import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Controller('health')
export class HealthController {
  constructor(private readonly config: ConfigService) {}

  @Get()
  getHealth() {
    const provider = (this.config.get<string>('GEOCODING_PROVIDER') ?? 'photon').toLowerCase();
    return {
      status: 'ok',
      service: 'logposemap-back',
      version: '0.3.2',
      geocodingProvider: provider === 'nominatim' ? 'nominatim' : 'photon',
      routingProvider: 'valhalla',
    };
  }
}
