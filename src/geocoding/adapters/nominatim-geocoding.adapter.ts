import type { GeocodingPlace, GeocodingProvider, GeocodingSearchQuery } from '../geocoding.types';
import { fetchJsonWithTimeout } from './http-error.util';

interface NominatimItem {
  place_id?: number | string;
  osm_id?: number | string;
  osm_type?: string;
  name?: string;
  display_name?: string;
  lat?: string | number;
  lon?: string | number;
  type?: string;
  class?: string;
  address?: {
    house_number?: string;
    road?: string;
    postcode?: string;
    city?: string;
    town?: string;
    village?: string;
    state?: string;
    country?: string;
  };
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function parseCoordinate(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function normalizeNominatimResponse(payload: unknown): GeocodingPlace[] {
  if (!Array.isArray(payload)) return [];

  const results: GeocodingPlace[] = [];
  payload.forEach((rawItem, index) => {
    if (!rawItem || typeof rawItem !== 'object') return;
    const item = rawItem as NominatimItem;
    const lat = parseCoordinate(item.lat);
    const lon = parseCoordinate(item.lon);
    if (lat === null || lon === null) return;

    const parts = cleanText(item.display_name)
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    const addr = item.address && typeof item.address === 'object' ? item.address : undefined;
    const locality = cleanText(addr?.city) || cleanText(addr?.town) || cleanText(addr?.village);
    const label = cleanText(item.name) || parts[0] || `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

    const addressParts = addr
      ? [
          [cleanText(addr.house_number), cleanText(addr.road)].filter(Boolean).join(' ').trim(),
          [cleanText(addr.postcode), locality].filter(Boolean).join(' ').trim(),
          cleanText(addr.state) && cleanText(addr.state) !== locality ? cleanText(addr.state) : '',
          cleanText(addr.country),
        ]
      : parts.slice(1, 4);
    const subtitleFromAddress = addr ? addressParts.filter(Boolean).filter(part => part !== label) : addressParts;

    const uniqueSubtitle = [...new Set(subtitleFromAddress.filter(Boolean))];
    const rawId = item.place_id != null ? `nominatim:${item.place_id}` : `nominatim:${index}:${lat.toFixed(5)}:${lon.toFixed(5)}`;

    results.push({
      id: rawId,
      label,
      subtitle: uniqueSubtitle.length > 0 ? uniqueSubtitle.join(', ') : null,
      lat,
      lon,
      type: cleanText(item.type) || cleanText(item.class) || null,
    });
  });

  return results;
}

export class NominatimGeocodingAdapter implements GeocodingProvider {
  readonly name = 'nominatim' as const;

  constructor(
    private readonly baseUrl: string,
    private readonly userAgent: string,
    private readonly timeoutMs: number,
    private readonly fetchImpl?: typeof fetch,
  ) {}

  async search(query: GeocodingSearchQuery): Promise<GeocodingPlace[]> {
    const url = new URL('/search', this.baseUrl.endsWith('/') ? this.baseUrl : `${this.baseUrl}/`);
    url.searchParams.set('q', query.q);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('limit', String(query.limit));
    url.searchParams.set('accept-language', query.lang);

    const payload = await fetchJsonWithTimeout<NominatimItem[]>({
      url: url.toString(),
      headers: { 'User-Agent': this.userAgent },
      timeoutMs: this.timeoutMs,
      fetchImpl: this.fetchImpl,
    });

    return normalizeNominatimResponse(payload).slice(0, query.limit);
  }
}
