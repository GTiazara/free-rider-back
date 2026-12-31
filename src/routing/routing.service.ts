import { Inject, Injectable } from '@nestjs/common';
import {
  ROUTING_PROVIDER,
  type RoutingProvider,
  type RoutingQuery,
  type RoutingResponse,
} from './routing.types';

@Injectable()
export class RoutingService {
  constructor(
    @Inject(ROUTING_PROVIDER)
    private readonly provider: RoutingProvider,
  ) {}

  async route(query: RoutingQuery): Promise<RoutingResponse> {
    const routes = await this.provider.route(query);
    return { routes };
  }
}
