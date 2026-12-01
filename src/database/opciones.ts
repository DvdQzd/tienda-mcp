import type { DataSourceOptions } from 'typeorm';
import { Documento } from '../documentos/documento.entity';
import { Fragmento } from '../documentos/fragmento.entity';
import { Producto } from '../productos/producto.entity';
import { Productos1764540000000 } from './migrations/1764540000000-productos';
import { Documentos1764540000001 } from './migrations/1764540000001-documentos';
import { EmbeddingsProductos1764540000002 } from './migrations/1764540000002-embeddings-productos';
import { ConversacionesYUso1764540000003 } from './migrations/1764540000003-conversaciones-y-uso';
import { Trazas1764540000004 } from './migrations/1764540000004-trazas';
import { Postventa1764540000005 } from './migrations/1764540000005-postventa';
import { AjustesStock1764540000006 } from './migrations/1764540000006-ajustes-stock';
import { AvisosPendientes1764540000007 } from './migrations/1764540000007-avisos-pendientes';
import { ItemPedido, Pedido } from '../postventa/pedido.entity';
import { SolicitudPostventa } from '../postventa/solicitud.entity';
import { Conversacion } from '../conversaciones/conversacion.entity';
import { Mensaje } from '../conversaciones/mensaje.entity';

// Las mismas opciones para la app y para la CLI de TypeORM.
// Entidades y migraciones explícitas: funciona igual compilado (dist) y en los tests (src).
export function opcionesBaseDeDatos(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    entities: [Producto, Documento, Fragmento, Conversacion, Mensaje, Pedido, ItemPedido, SolicitudPostventa],
    migrations: [
      Productos1764540000000,
      Documentos1764540000001,
      EmbeddingsProductos1764540000002,
      ConversacionesYUso1764540000003,
      Trazas1764540000004,
      Postventa1764540000005,
      AjustesStock1764540000006,
      AvisosPendientes1764540000007,
    ],
    migrationsRun: true, // aplica las migraciones pendientes al arrancar
    synchronize: false, // el esquema lo definen las migraciones, nunca las entidades
  };
}
