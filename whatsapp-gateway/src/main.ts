import 'reflect-metadata';
import * as path from 'path';
import * as dotenv from 'dotenv';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors({ origin: '*' });
  const port = Number(process.env.WA_GATEWAY_PORT || 3001);
  await app.listen(port);
  console.log(`NestJS WhatsApp Gateway running on http://localhost:${port}`);
}

bootstrap();
