import type { RoutingPoint } from './routing.types';

interface DecodedChunk {
  delta: number;
  nextIndex: number;
}

function decodeChunk(encoded: string, startIndex: number): DecodedChunk | null {
  let result = 0;
  let shift = 0;
  let index = startIndex;

  while (index < encoded.length) {
    const code = encoded.charCodeAt(index) - 63;
    index += 1;

    if (code < 0 || code > 63) {
      return null;
    }

    result |= (code & 0x1f) << shift;
    shift += 5;

    if (code < 0x20) {
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      return { delta, nextIndex: index };
    }

    if (shift > 30) {
      return null;
    }
  }

  return null;
}

/**
 * Décode une polyligne encodée (Valhalla utilise une précision de 6 décimales).
 * Retourne un tableau vide si la chaîne est vide, malformée ou hors bornes.
 */
export function decodePolyline(encoded: string, precision = 6): RoutingPoint[] {
  if (typeof encoded !== 'string' || encoded.length === 0) {
    return [];
  }

  const factor = 10 ** precision;
  const points: RoutingPoint[] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  while (index < encoded.length) {
    const latChunk = decodeChunk(encoded, index);
    if (!latChunk) return [];
    index = latChunk.nextIndex;

    const lonChunk = decodeChunk(encoded, index);
    if (!lonChunk) return [];
    index = lonChunk.nextIndex;

    lat += latChunk.delta;
    lon += lonChunk.delta;

    const point = { lat: lat / factor, lon: lon / factor };
    if (
      !Number.isFinite(point.lat) ||
      !Number.isFinite(point.lon) ||
      point.lat < -90 ||
      point.lat > 90 ||
      point.lon < -180 ||
      point.lon > 180
    ) {
      return [];
    }

    points.push(point);
  }

  return points;
}
