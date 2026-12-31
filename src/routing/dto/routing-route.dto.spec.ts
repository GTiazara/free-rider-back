import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RoutingRouteDto } from './routing-route.dto';

const validQuery = {
  fromLat: '45.7578',
  fromLon: '4.832',
  toLat: '45.7719',
  toLon: '4.8902',
};

async function validateQuery(plain: Record<string, unknown>) {
  return validate(plainToInstance(RoutingRouteDto, plain));
}

describe('RoutingRouteDto', () => {
  it('accepte une requête valide avec les valeurs par défaut', async () => {
    const dto = plainToInstance(RoutingRouteDto, validQuery);
    const errors = await validate(dto);

    expect(errors).toHaveLength(0);
    expect(dto.fromLat).toBeCloseTo(45.7578, 6);
    expect(dto.fromLon).toBeCloseTo(4.832, 6);
    expect(dto.toLat).toBeCloseTo(45.7719, 6);
    expect(dto.toLon).toBeCloseTo(4.8902, 6);
    expect(dto.profile).toBe('car');
    expect(dto.alternatives).toBe(2);
    expect(dto.avoidHighways).toBe(false);
    expect(dto.avoidTolls).toBe(false);
    expect(dto.avoidFerries).toBe(false);
  });

  it('accepte les options d’évitement booléennes true/false (insensibles à la casse)', async () => {
    const dto = plainToInstance(RoutingRouteDto, {
      ...validQuery,
      avoidHighways: 'true',
      avoidTolls: ' FALSE ',
      avoidFerries: true,
    });
    const errors = await validate(dto);

    expect(errors).toHaveLength(0);
    expect(dto.avoidHighways).toBe(true);
    expect(dto.avoidTolls).toBe(false);
    expect(dto.avoidFerries).toBe(true);
  });

  it('rejette les options d’évitement non booléennes ou vides', async () => {
    for (const key of ['avoidHighways', 'avoidTolls', 'avoidFerries']) {
      for (const value of ['', '1', '0', 'yes', 'abc', ['true', 'false']]) {
        expect(
          (await validateQuery({ ...validQuery, [key]: value })).length,
        ).toBeGreaterThan(0);
      }
    }
  });

  it('normalise le profil et accepte les bornes alternatives 0 et 2', async () => {
    const dto = plainToInstance(RoutingRouteDto, {
      ...validQuery,
      profile: '  Bicycle ',
      alternatives: '0',
    });
    const errors = await validate(dto);

    expect(errors).toHaveLength(0);
    expect(dto.profile).toBe('bicycle');
    expect(dto.alternatives).toBe(0);

    expect(await validateQuery({ ...validQuery, alternatives: 2 })).toHaveLength(0);
  });

  it('rejette chaque coordonnée absente ou non numérique', async () => {
    for (const key of ['fromLat', 'fromLon', 'toLat', 'toLon']) {
      const missing = { ...validQuery } as Record<string, unknown>;
      delete missing[key];
      expect((await validateQuery(missing)).length).toBeGreaterThan(0);

      expect((await validateQuery({ ...validQuery, [key]: 'abc' })).length).toBeGreaterThan(0);
      expect((await validateQuery({ ...validQuery, [key]: '' })).length).toBeGreaterThan(0);
    }
  });

  it('rejette les coordonnées hors bornes', async () => {
    expect((await validateQuery({ ...validQuery, fromLat: 91 })).length).toBeGreaterThan(0);
    expect((await validateQuery({ ...validQuery, fromLat: -91 })).length).toBeGreaterThan(0);
    expect((await validateQuery({ ...validQuery, fromLon: 181 })).length).toBeGreaterThan(0);
    expect((await validateQuery({ ...validQuery, toLat: -181 })).length).toBeGreaterThan(0);
  });

  it('rejette un profil inconnu', async () => {
    expect((await validateQuery({ ...validQuery, profile: 'truck' })).length).toBeGreaterThan(0);
    expect((await validateQuery({ ...validQuery, profile: '' })).length).toBeGreaterThan(0);
  });

  it('rejette des alternatives hors bornes ou non entières', async () => {
    for (const alternatives of [-1, 3, 1.5, 'abc', '']) {
      expect(
        (await validateQuery({ ...validQuery, alternatives })).length,
      ).toBeGreaterThan(0);
    }
  });
});
