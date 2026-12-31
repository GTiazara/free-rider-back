export interface GeocodingPlace {
  id: string;
  label: string;
  subtitle: string | null;
  lat: number;
  lon: number;
  type: string | null;
}

export interface GeocodingSearchQuery {
  q: string;
  limit: number;
  lat?: number;
  lon?: number;
  lang: string;
}

export interface GeocodingSearchResponse {
  results: GeocodingPlace[];
}

export interface GeocodingProvider {
  readonly name: 'photon' | 'nominatim';
  search(query: GeocodingSearchQuery): Promise<GeocodingPlace[]>;
}

export const GEOCODING_PROVIDER = Symbol('GEOCODING_PROVIDER');
