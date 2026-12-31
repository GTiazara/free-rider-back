import { ValidationPipe } from '@nestjs/common';

export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: false,
    transform: true,
    // Les conversions numériques sont explicites dans les DTO (@Type/@Transform)
    // afin de rejeter les chaînes vides au lieu de les convertir silencieusement en 0.
    transformOptions: { enableImplicitConversion: false },
  });
}
