import type { GeocodingPlace, GeocodingProvider, GeocodingSearchQuery } from '../geocoding.types';
import { fetchJsonWithTimeout } from './http-error.util';

interface PhotonFeature {
  geometry?: {
    coordinates?: [number, number];
  };
  properties?: {
    osm_id?: number | string;
    osm_type?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    postcode?: string;
    city?: string;
    town?: string;
    village?: string;
    state?: string;
    country?: string;
    type?: string;
    osm_value?: string;
  };
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function normalizePhotonResponse(payload: unknown): GeocodingPlace[] {
  if (!payload || typeof payload !== 'object') return [];
  const features = (payload as { features?: unknown }).features;
  if (!Array.isArray(features)) return [];

  const results: GeocodingPlace[] = [];
  features.forEach((rawFeature, index) => {
    if (!rawFeature || typeof rawFeature !== 'object') return;
    const feature = rawFeature as PhotonFeature;
    const coords = feature.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return;
    const [lon, lat] = coords;
    if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) return;

    const props = feature.properties && typeof feature.properties === 'object' ? feature.properties : {};
    const name = cleanText(props.name);
    const region = cleanText(props.state);
    const locality = cleanText(props.city) || cleanText(props.town) || cleanText(props.village);
    const streetLine = [cleanText(props.housenumber), cleanText(props.street)].filter(Boolean).join(' ').trim();
    const label = name || streetLine || locality || `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

    const subtitleParts = [
      name ? streetLine : '',
      [cleanText(props.postcode), locality].filter(Boolean).join(' ').trim(),
      region && region !== locality ? region : '',
      cleanText(props.country),
    ].filter(part => part && part !== label);

    const uniqueSubtitle = [...new Set(subtitleParts)];
    const osmId = props.osm_id;
    const rawId = osmId != null ? `photon:${cleanText(props.osm_type) || 'X'}:${osmId}` : `photon:${index}:${lat.toFixed(5)}:${lon.toFixed(5)}`;

    results.push({
      id: rawId,
      label,
      subtitle: uniqueSubtitle.length > 0 ? uniqueSubtitle.join(', ') : null,
      lat,
      lon,
      type: cleanText(props.type) || cleanText(props.osm_value) || null,
    });
  });

  return results;
}

export class PhotonGeocodingAdapter implements GeocodingProvider {
  readonly name = 'photon' as const;

  constructor(
    private readonly baseUrl: string,
    private readonly userAgent: string,
    private readonly timeoutMs: number,
    private readonly fetchImpl?: typeof fetch,
  ) {}

  async search(query: GeocodingSearchQuery): Promise<GeocodingPlace[]> {
    const url = new URL('/api', this.baseUrl.endsWith('/') ? this.baseUrl : `${this.baseUrl}/`);
    url.searchParams.set('q', query.q);
    url.searchParams.set('limit', String(query.limit));
    url.searchParams.set('lang', query.lang);
    if (query.lat != null && query.lon != null) {
      url.searchParams.set('lat', String(query.lat));
      url.searchParams.set('lon', String(query.lon));
    }

    const payload = await fetchJsonWithTimeout<PhotonResponse>({
      url: url.toString(),
      headers: { 'User-Agent': this.userAgent },
      timeoutMs: this.timeoutMs,
      fetchImpl: this.fetchImpl,
    });

    return normalizePhotonResponse(payload).slice(0, query.limit);
  }
}
