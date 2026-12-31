import { Controller, Get, Query } from '@nestjs/common';
import { SearchGeocodingDto } from './dto/search-geocoding.dto';
import { GeocodingService } from './geocoding.service';
import type { GeocodingSearchResponse } from './geocoding.types';

@Controller('geocoding')
export class GeocodingController {
  constructor(private readonly geocodingService: GeocodingService) {}

  @Get('search')
  search(@Query() query: SearchGeocodingDto): Promise<GeocodingSearchResponse> {
    return this.geocodingService.search({
      q: query.q,
      limit: query.limit,
      lat: query.lat,
      lon: query.lon,
      lang: query.lang,
    });
  }
}
