import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NominatimGeocodingAdapter } from './adapters/nominatim-geocoding.adapter';
import { PhotonGeocodingAdapter } from './adapters/photon-geocoding.adapter';
import { GeocodingController } from './geocoding.controller';
import { GeocodingService } from './geocoding.service';
import { GEOCODING_PROVIDER, type GeocodingProvider } from './geocoding.types';

@Module({
  controllers: [GeocodingController],
  providers: [
    GeocodingService,
    {
      provide: GEOCODING_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): GeocodingProvider => {
        const provider = (config.get<string>('GEOCODING_PROVIDER') ?? 'photon').toLowerCase();
        const userAgent = config.get<string>('GEOCODING_USER_AGENT') ?? 'LogPoseMap/0.2.0 (https://logposemap.local)';
        const rawTimeout = Number(config.get<string>('GEOCODING_TIMEOUT_MS') ?? 5000);
        const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : 5000;

        if (provider === 'nominatim') {
          const baseUrl = config.get<string>('GEOCODING_BASE_URL') ?? 'https://nominatim.openstreetmap.org';
          return new NominatimGeocodingAdapter(baseUrl, userAgent, timeoutMs);
        }

        const baseUrl = config.get<string>('GEOCODING_BASE_URL') ?? 'https://photon.komoot.io';
        return new PhotonGeocodingAdapter(baseUrl, userAgent, timeoutMs);
      },
    },
  ],
  exports: [GeocodingService],
})
export class GeocodingModule {}
