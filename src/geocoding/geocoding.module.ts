import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TtlCache } from '../common/cache/ttl-cache';
import { resolveUserAgent } from '../config/appVersion';
import { NominatimGeocodingAdapter } from './adapters/nominatim-geocoding.adapter';
import { PhotonGeocodingAdapter } from './adapters/photon-geocoding.adapter';
import { GeocodingController } from './geocoding.controller';
import { GEOCODING_CACHE, GeocodingService } from './geocoding.service';
import {
  GEOCODING_PROVIDER,
  type GeocodingProvider,
  type GeocodingSearchResponse,
} from './geocoding.types';

export const DEFAULT_GEOCODING_CACHE_TTL_MS = 60_000;
export const DEFAULT_GEOCODING_CACHE_MAX_ENTRIES = 500;

function readCacheConfig(value: string | undefined, fallback: number, allowZero: boolean): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  if (parsed < 0) return fallback;
  if (parsed === 0 && !allowZero) return fallback;
  return Math.trunc(parsed);
}

@Module({
  controllers: [GeocodingController],
  providers: [
    {
      provide: GEOCODING_CACHE,
      inject: [ConfigService],
      useFactory: (config: ConfigService): TtlCache<string, GeocodingSearchResponse> => {
        const ttlMs = readCacheConfig(
          config.get<string>('GEOCODING_CACHE_TTL_MS'),
          DEFAULT_GEOCODING_CACHE_TTL_MS,
          true,
        );
        const maxEntries = readCacheConfig(
          config.get<string>('GEOCODING_CACHE_MAX_ENTRIES'),
          DEFAULT_GEOCODING_CACHE_MAX_ENTRIES,
          false,
        );
        return new TtlCache<string, GeocodingSearchResponse>({ ttlMs, maxEntries });
      },
    },
    {
      provide: GEOCODING_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): GeocodingProvider => {
        const provider = (config.get<string>('GEOCODING_PROVIDER') ?? 'photon').toLowerCase();
        const userAgent = resolveUserAgent(config.get<string>('GEOCODING_USER_AGENT'));
        const rawTimeout = Number(config.get<string>('GEOCODING_TIMEOUT_MS') ?? 5000);
        const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : 5000;

        if (provider === 'nominatim') {
          const baseUrl =
            config.get<string>('GEOCODING_BASE_URL') ?? 'https://nominatim.openstreetmap.org';
          return new NominatimGeocodingAdapter(baseUrl, userAgent, timeoutMs);
        }

        const baseUrl = config.get<string>('GEOCODING_BASE_URL') ?? 'https://photon.komoot.io';
        return new PhotonGeocodingAdapter(baseUrl, userAgent, timeoutMs);
      },
    },
    GeocodingService,
  ],
  exports: [GeocodingService],
})
export class GeocodingModule {}
