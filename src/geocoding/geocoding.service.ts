import { Inject, Injectable, Optional } from '@nestjs/common';
import { TtlCache } from '../common/cache/ttl-cache';
import {
  GEOCODING_PROVIDER,
  type GeocodingProvider,
  type GeocodingSearchQuery,
  type GeocodingSearchResponse,
} from './geocoding.types';

export const GEOCODING_CACHE = Symbol('GEOCODING_CACHE');

/** Clé canonique d'une recherche de géocodage. */
export function geocodingCacheKey(query: GeocodingSearchQuery): string {
  return JSON.stringify([
    query.q,
    query.limit,
    query.lat ?? null,
    query.lon ?? null,
    query.lang,
  ]);
}

@Injectable()
export class GeocodingService {
  constructor(
    @Inject(GEOCODING_PROVIDER)
    private readonly provider: GeocodingProvider,
    @Optional()
    @Inject(GEOCODING_CACHE)
    private readonly cache?: TtlCache<string, GeocodingSearchResponse>,
  ) {}

  async search(query: GeocodingSearchQuery): Promise<GeocodingSearchResponse> {
    const key = geocodingCacheKey(query);
    const cached = this.cache?.get(key);
    if (cached) return cached;

    const results = await this.provider.search(query);
    const response: GeocodingSearchResponse = { results };
    // Seuls les succès sont mis en cache : une exception remonte sans écriture.
    this.cache?.set(key, response);
    return response;
  }
}
