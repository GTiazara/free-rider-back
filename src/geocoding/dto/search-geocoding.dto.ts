import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class SearchGeocodingDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Le paramètre q doit être une chaîne de caractères.' })
  @MinLength(3, { message: 'Le paramètre q doit contenir au moins 3 caractères.' })
  @MaxLength(200, { message: 'Le paramètre q ne doit pas dépasser 200 caractères.' })
  q!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Le paramètre limit doit être un entier.' })
  @Min(1, { message: 'Le paramètre limit doit être compris entre 1 et 10.' })
  @Max(10, { message: 'Le paramètre limit doit être compris entre 1 et 10.' })
  limit: number = 5;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Le paramètre lat doit être un nombre.' })
  @Min(-90, { message: 'Le paramètre lat doit être compris entre -90 et 90.' })
  @Max(90, { message: 'Le paramètre lat doit être compris entre -90 et 90.' })
  lat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Le paramètre lon doit être un nombre.' })
  @Min(-180, { message: 'Le paramètre lon doit être compris entre -180 et 180.' })
  @Max(180, { message: 'Le paramètre lon doit être compris entre -180 et 180.' })
  lon?: number;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsString({ message: 'Le paramètre lang doit être une chaîne.' })
  @Matches(/^[a-z]{2}$/, { message: 'Le paramètre lang doit être un code ISO à 2 lettres.' })
  lang: string = 'fr';
}
