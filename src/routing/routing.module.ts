import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TtlCache } from '../common/cache/ttl-cache';
import { resolveUserAgent } from '../config/appVersion';
import { ValhallaRoutingAdapter } from './adapters/valhalla-routing.adapter';
import { RoutingController } from './routing.controller';
import { ROUTING_CACHE, RoutingService } from './routing.service';
import {
  ROUTING_PROVIDER,
  type RoutingProvider,
  type RoutingResponse,
} from './routing.types';

export const DEFAULT_ROUTING_CACHE_TTL_MS = 30_000;
export const DEFAULT_ROUTING_CACHE_MAX_ENTRIES = 200;

function readCacheConfig(value: string | undefined, fallback: number, allowZero: boolean): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  if (parsed < 0) return fallback;
  if (parsed === 0 && !allowZero) return fallback;
  return Math.trunc(parsed);
}

@Module({
  controllers: [RoutingController],
  providers: [
    {
      provide: ROUTING_CACHE,
      inject: [ConfigService],
      useFactory: (config: ConfigService): TtlCache<string, RoutingResponse> => {
        const ttlMs = readCacheConfig(
          config.get<string>('ROUTING_CACHE_TTL_MS'),
          DEFAULT_ROUTING_CACHE_TTL_MS,
          true,
        );
        const maxEntries = readCacheConfig(
          config.get<string>('ROUTING_CACHE_MAX_ENTRIES'),
          DEFAULT_ROUTING_CACHE_MAX_ENTRIES,
          false,
        );
        return new TtlCache<string, RoutingResponse>({ ttlMs, maxEntries });
      },
    },
    {
      provide: ROUTING_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): RoutingProvider => {
        // Valhalla est le seul fournisseur implémenté ; toute valeur inconnue retombe dessus.
        const baseUrl =
          config.get<string>('ROUTING_BASE_URL') ?? 'https://valhalla1.openstreetmap.de';
        const userAgent = resolveUserAgent(config.get<string>('ROUTING_USER_AGENT'));
        const rawTimeout = Number(config.get<string>('ROUTING_TIMEOUT_MS') ?? 8000);
        const timeoutMs =
          Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : 8000;

        return new ValhallaRoutingAdapter(baseUrl, userAgent, timeoutMs);
      },
    },
    RoutingService,
  ],
  exports: [RoutingService],
})
export class RoutingModule {}
