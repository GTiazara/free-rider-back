import { Inject, Injectable } from '@nestjs/common';
import {
  GEOCODING_PROVIDER,
  type GeocodingProvider,
  type GeocodingSearchQuery,
  type GeocodingSearchResponse,
} from './geocoding.types';

@Injectable()
export class GeocodingService {
  constructor(
    @Inject(GEOCODING_PROVIDER)
    private readonly provider: GeocodingProvider,
  ) {}

  async search(query: GeocodingSearchQuery): Promise<GeocodingSearchResponse> {
    const results = await this.provider.search(query);
    return { results };
  }
}
