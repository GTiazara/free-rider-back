import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { SafeExceptionFilter } from './common/filters/safe-exception.filter';
import { createValidationPipe } from './common/pipes/validation-pipe.factory';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);

  const corsRaw = config.get<string>('CORS_ORIGIN') ?? 'http://localhost:5173,http://localhost:8080';
  const origins = corsRaw
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: origins.includes('*') ? true : origins,
    methods: ['GET', 'HEAD', 'OPTIONS'],
  });

  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new SafeExceptionFilter());

  const port = Number(config.get<string>('PORT') ?? 3000);
  await app.listen(port, '0.0.0.0');
}

void bootstrap();
