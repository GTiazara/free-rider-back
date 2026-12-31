import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';
import { ROUTE_PROFILES, type RouteProfile } from '../routing.types';

function toStrictNumber({ value }: { value: unknown }): unknown {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? Number.NaN : Number(trimmed);
  }
  return value;
}

function toStrictBoolean({ value }: { value: unknown }): unknown {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return value;
}

export class RoutingRouteDto {
  @Transform(toStrictNumber)
  @IsNumber(
    { allowNaN: false, allowInfinity: false },
    { message: 'Le paramètre fromLat doit être un nombre.' },
  )
  @Min(-90, { message: 'Le paramètre fromLat doit être compris entre -90 et 90.' })
  @Max(90, { message: 'Le paramètre fromLat doit être compris entre -90 et 90.' })
  fromLat!: number;

  @Transform(toStrictNumber)
  @IsNumber(
    { allowNaN: false, allowInfinity: false },
    { message: 'Le paramètre fromLon doit être un nombre.' },
  )
  @Min(-180, { message: 'Le paramètre fromLon doit être compris entre -180 et 180.' })
  @Max(180, { message: 'Le paramètre fromLon doit être compris entre -180 et 180.' })
  fromLon!: number;

  @Transform(toStrictNumber)
  @IsNumber(
    { allowNaN: false, allowInfinity: false },
    { message: 'Le paramètre toLat doit être un nombre.' },
  )
  @Min(-90, { message: 'Le paramètre toLat doit être compris entre -90 et 90.' })
  @Max(90, { message: 'Le paramètre toLat doit être compris entre -90 et 90.' })
  toLat!: number;

  @Transform(toStrictNumber)
  @IsNumber(
    { allowNaN: false, allowInfinity: false },
    { message: 'Le paramètre toLon doit être un nombre.' },
  )
  @Min(-180, { message: 'Le paramètre toLon doit être compris entre -180 et 180.' })
  @Max(180, { message: 'Le paramètre toLon doit être compris entre -180 et 180.' })
  toLon!: number;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsIn(ROUTE_PROFILES, {
    message: 'Le paramètre profile doit être car, motorcycle, bicycle ou pedestrian.',
  })
  profile: RouteProfile = 'car';

  @IsOptional()
  @Transform(toStrictNumber)
  @IsInt({ message: 'Le paramètre alternatives doit être un entier.' })
  @Min(0, { message: 'Le paramètre alternatives doit être compris entre 0 et 2.' })
  @Max(2, { message: 'Le paramètre alternatives doit être compris entre 0 et 2.' })
  alternatives: number = 2;

  @IsOptional()
  @Transform(toStrictBoolean)
  @IsBoolean({ message: 'Le paramètre avoidHighways doit être un booléen (true ou false).' })
  avoidHighways: boolean = false;

  @IsOptional()
  @Transform(toStrictBoolean)
  @IsBoolean({ message: 'Le paramètre avoidTolls doit être un booléen (true ou false).' })
  avoidTolls: boolean = false;

  @IsOptional()
  @Transform(toStrictBoolean)
  @IsBoolean({ message: 'Le paramètre avoidFerries doit être un booléen (true ou false).' })
  avoidFerries: boolean = false;

  @IsOptional()
  @Transform(toStrictBoolean)
  @IsBoolean({ message: 'Le paramètre traffic doit être un booléen (true ou false).' })
  traffic: boolean = false;
}
