import './sin-vectorizar-al-arrancar';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { ProductosVectorizacion } from '../productos/productos-vectorizacion.service';

// npm run vectorizar -- [tamaño de lote]
// Backfill fuera del servidor HTTP: para catálogos grandes o al cambiar de modelo.
async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['log', 'warn', 'error'],
  });
  const vectorizacion = app.get(ProductosVectorizacion);
  console.log('Antes:', await vectorizacion.estado());
  const resultado = await vectorizacion.backfill({ tamanoLote: Number(process.argv[2] ?? 50) });
  console.log('Resultado:', resultado);
  console.log('Después:', await vectorizacion.estado());
  await app.close();
}
void main();
