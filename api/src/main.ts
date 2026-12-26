import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'fs';
import { join } from 'path';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Render is a proxy in front of the app: this tells Express the visitor used HTTPS.
  app.set('trust proxy', 1);
  app.useBodyParser('json', { limit: '1mb' }); // brush drawings can be large
  // After `npm run build` in web/, the API also serves the website.
  const web = join(__dirname, '..', '..', 'web', 'dist');
  if (existsSync(web)) app.useStaticAssets(web);
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
