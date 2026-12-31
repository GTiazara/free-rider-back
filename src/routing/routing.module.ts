import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ValhallaRoutingAdapter } from './adapters/valhalla-routing.adapter';
import { RoutingController } from './routing.controller';
import { RoutingService } from './routing.service';
import { ROUTING_PROVIDER, type RoutingProvider } from './routing.types';

@Module({
  controllers: [RoutingController],
  providers: [
    RoutingService,
    {
      provide: ROUTING_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): RoutingProvider => {
        // Valhalla est le seul fournisseur implémenté ; toute valeur inconnue retombe dessus.
        const baseUrl =
          config.get<string>('ROUTING_BASE_URL') ?? 'https://valhalla1.openstreetmap.de';
        const userAgent =
          config.get<string>('ROUTING_USER_AGENT') ??
          'LogPoseMap/0.3.0 (https://logposemap.local)';
        const rawTimeout = Number(config.get<string>('ROUTING_TIMEOUT_MS') ?? 8000);
        const timeoutMs =
          Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : 8000;

        return new ValhallaRoutingAdapter(baseUrl, userAgent, timeoutMs);
      },
    },
  ],
  exports: [RoutingService],
})
export class RoutingModule {}
