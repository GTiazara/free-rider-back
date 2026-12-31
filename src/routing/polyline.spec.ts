import { decodePolyline } from './polyline';
import type { RoutingPoint } from './routing.types';

function encodeSigned(value: number): string {
  let v = value < 0 ? ~(value << 1) : value << 1;
  let out = '';
  while (v >= 0x20) {
    out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
    v >>= 5;
  }
  out += String.fromCharCode(v + 63);
  return out;
}

function encodePolyline(points: RoutingPoint[], precision = 6): string {
  const factor = 10 ** precision;
  let lastLat = 0;
  let lastLon = 0;
  let out = '';
  for (const point of points) {
    const lat = Math.round(point.lat * factor);
    const lon = Math.round(point.lon * factor);
    out += encodeSigned(lat - lastLat) + encodeSigned(lon - lastLon);
    lastLat = lat;
    lastLon = lon;
  }
  return out;
}

describe('decodePolyline', () => {
  it('décode une polyligne standard (précision 5)', () => {
    const points = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5);
    expect(points).toHaveLength(3);
    expect(points[0].lat).toBeCloseTo(38.5, 5);
    expect(points[0].lon).toBeCloseTo(-120.2, 5);
    expect(points[1].lat).toBeCloseTo(40.7, 5);
    expect(points[1].lon).toBeCloseTo(-120.95, 5);
    expect(points[2].lat).toBeCloseTo(43.252, 5);
    expect(points[2].lon).toBeCloseTo(-126.453, 5);
  });

  it('décode une polyligne de précision 6 avec deltas négatifs', () => {
    const source: RoutingPoint[] = [
      { lat: 45.7578, lon: 4.832 },
      { lat: 45.7719, lon: 4.8902 },
      { lat: 45.764, lon: 4.8357 },
      { lat: -33.8688, lon: -151.2093 },
    ];
    const decoded = decodePolyline(encodePolyline(source), 6);
    expect(decoded).toHaveLength(source.length);
    source.forEach((point, index) => {
      expect(decoded[index].lat).toBeCloseTo(point.lat, 6);
      expect(decoded[index].lon).toBeCloseTo(point.lon, 6);
    });
  });

  it('retourne un tableau vide pour une chaîne vide, malformée ou tronquée', () => {
    expect(decodePolyline('', 6)).toEqual([]);
    expect(decodePolyline('!!!', 6)).toEqual([]);
    const valid = encodePolyline([{ lat: 45.7578, lon: 4.832 }]);
    expect(decodePolyline(valid.slice(0, -1), 6)).toEqual([]);
  });

  it('retourne un tableau vide si les coordonnées décodées sont hors bornes', () => {
    expect(decodePolyline(encodePolyline([{ lat: 91, lon: 4.8 }]), 6)).toEqual([]);
    expect(decodePolyline(encodePolyline([{ lat: 45.7, lon: 181 }]), 6)).toEqual([]);
  });
});
