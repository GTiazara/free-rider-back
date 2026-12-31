import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SearchGeocodingDto } from './search-geocoding.dto';

describe('SearchGeocodingDto', () => {
  it('accepte une requête valide avec valeurs par défaut', async () => {
    const dto = plainToInstance(SearchGeocodingDto, { q: '  Lyon  ' });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.q).toBe('Lyon');
    expect(dto.limit).toBe(5);
    expect(dto.lang).toBe('fr');
  });

  it('rejette un paramètre q absent ou trop court', async () => {
    const missing = plainToInstance(SearchGeocodingDto, {});
    expect((await validate(missing)).length).toBeGreaterThan(0);

    const short = plainToInstance(SearchGeocodingDto, { q: 'ab' });
    expect((await validate(short)).length).toBeGreaterThan(0);
  });

  it('rejette une limite hors borne (1..10)', async () => {
    const tooLow = plainToInstance(SearchGeocodingDto, { q: 'Paris', limit: '0' });
    expect((await validate(tooLow)).length).toBeGreaterThan(0);

    const tooHigh = plainToInstance(SearchGeocodingDto, { q: 'Paris', limit: '11' });
    expect((await validate(tooHigh)).length).toBeGreaterThan(0);
  });

  it('rejette des coordonnées invalides', async () => {
    const badLat = plainToInstance(SearchGeocodingDto, { q: 'Paris', lat: '95' });
    expect((await validate(badLat)).length).toBeGreaterThan(0);

    const badLon = plainToInstance(SearchGeocodingDto, { q: 'Paris', lon: '-200' });
    expect((await validate(badLon)).length).toBeGreaterThan(0);
  });
});
