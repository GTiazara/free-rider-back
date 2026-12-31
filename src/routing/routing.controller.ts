import { Controller, Get, Query } from '@nestjs/common';
import { RoutingRouteDto } from './dto/routing-route.dto';
import { RoutingService } from './routing.service';
import type { RoutingResponse } from './routing.types';

@Controller('routing')
export class RoutingController {
  constructor(private readonly routingService: RoutingService) {}

  @Get('route')
  route(@Query() query: RoutingRouteDto): Promise<RoutingResponse> {
    return this.routingService.route({
      from: { lat: query.fromLat, lon: query.fromLon },
      to: { lat: query.toLat, lon: query.toLon },
      profile: query.profile,
      alternatives: query.alternatives,
      avoidHighways: query.avoidHighways,
      avoidTolls: query.avoidTolls,
      avoidFerries: query.avoidFerries,
      traffic: query.traffic,
    });
  }
}
