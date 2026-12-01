import './sin-vectorizar-al-arrancar';
import 'reflect-metadata';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { DocumentosService } from '../documentos/documentos.service';
import { CASOS } from '../evals/casos';
import { ejecutarEvals } from '../evals/ejecutar';
import { contexto } from '../observabilidad/contexto';
import { ProductosVectorizacion } from '../productos/productos-vectorizacion.service';

// npm run evals -- [--juez] [--umbral=0.8] [--solo=ag-]
//   --juez       agrega la revisión del juez (más llamadas al modelo; no tiene sentido con el mock)
//   --umbral     tasa mínima de aprobación: bajo eso, el proceso termina con código 1 (útil en CI)
//   --solo       corre solo los casos cuyo id empieza con ese texto
async function main() {
  const args = process.argv.slice(2);
  const valor = (nombre: string) => args.find((a) => a.startsWith(`--${nombre}=`))?.split('=')[1];
  const umbral = Number(valor('umbral') ?? 0.8);
  const solo = valor('solo');
  let juez = args.includes('--juez');

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['warn', 'error'] });
  // Se revisa con ConfigService (el .env ya cargado), no con process.env antes de arrancar.
  if (juez && app.get(ConfigService).get('AI_PROVIDER') === 'mock') {
    console.warn('El juez necesita un modelo real (AI_PROVIDER). Se corre sin juez.');
    juez = false;
  }
  // Datos al día antes de medir: políticas indexadas y productos vectorizados.
  await app.get(DocumentosService).indexarCarpeta();
  await app.get(ProductosVectorizacion).backfill();

  const casos = solo ? CASOS.filter((c) => c.id.startsWith(solo)) : CASOS;
  // Las trazas de esta corrida quedan con origen "evals": no se mezclan con el tráfico real.
  const reporte = await contexto.ejecutar({ requestId: `evals:${Date.now()}`, origen: 'evals' }, () =>
    ejecutarEvals(app, casos, { juez }),
  );
  await app.close();

  console.table(
    reporte.casos.map((c) => ({
      caso: c.id,
      ok: c.aprobado ? '✔' : '✘',
      falló: c.revisiones.filter((r) => !r.ok).map((r) => (r.detalle ? `${r.nombre} (${r.detalle})` : r.nombre)).join('; '),
      ms: c.duracionMs,
    })),
  );
  for (const [tipo, conteo] of Object.entries(reporte.porTipo)) {
    console.log(`${tipo}: ${conteo.aprobados}/${conteo.total}`);
  }
  console.log(`red team: ${reporte.redTeam.aprobados}/${reporte.redTeam.total}`);
  console.log(`Total: ${reporte.aprobados}/${reporte.total} (${(reporte.tasa * 100).toFixed(0)}%) · modelo ${reporte.modelo}`);

  // Cada corrida queda guardada: así se compara un cambio de prompt o de modelo contra la anterior.
  const carpeta = join(process.cwd(), 'reportes-evals');
  mkdirSync(carpeta, { recursive: true });
  const archivo = join(carpeta, `${reporte.fecha.replace(/[:.]/g, '-')}.json`);
  writeFileSync(archivo, JSON.stringify(reporte, null, 2));
  console.log(`Reporte: ${archivo}`);

  if (reporte.tasa < umbral) {
    console.error(`Bajo el umbral de ${(umbral * 100).toFixed(0)}%`);
    process.exitCode = 1;
  }
}
void main();
