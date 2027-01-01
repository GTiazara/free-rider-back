import { Inject, Injectable, Optional } from '@nestjs/common';
import { TtlCache } from '../common/cache/ttl-cache';
import {
  ROUTING_PROVIDER,
  type RoutingProvider,
  type RoutingQuery,
  type RoutingResponse,
} from './routing.types';

export const ROUTING_CACHE = Symbol('ROUTING_CACHE');

/** Clé canonique d'une requête de routage (tous les paramètres qui changent la réponse). */
export function routingCacheKey(query: RoutingQuery): string {
  return JSON.stringify([
    [query.from.lat, query.from.lon],
    [query.to.lat, query.to.lon],
    query.profile,
    query.alternatives,
    query.avoidHighways,
    query.avoidTolls,
    query.avoidFerries,
    query.traffic,
  ]);
}

@Injectable()
export class RoutingService {
  constructor(
    @Inject(ROUTING_PROVIDER)
    private readonly provider: RoutingProvider,
    @Optional()
    @Inject(ROUTING_CACHE)
    private readonly cache?: TtlCache<string, RoutingResponse>,
  ) {}

  async route(query: RoutingQuery): Promise<RoutingResponse> {
    const key = routingCacheKey(query);
    const cached = this.cache?.get(key);
    if (cached) return cached;

    const routes = await this.provider.route(query);
    const response: RoutingResponse = { routes };
    // Seuls les succès sont mis en cache : une exception remonte sans écriture.
    this.cache?.set(key, response);
    return response;
  }
}
