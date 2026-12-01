import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Pedido } from './pedido.entity';
import { haceDias } from './reglas';

// Pedidos de demo: cada uno muestra un caso de la política. Las fechas son relativas al
// día en que se siembran, así el demo funciona cualquier día (los correos son ficticios).
function pedidosDemo(): Omit<Pedido, 'creadoEn'>[] {
  return [
    {
      // Entregado hace 5 días: puede cambiar o devolver.
      numero: 'TM-1001', email: 'ana@example.com', estado: 'entregado', entregadoEn: haceDias(5), totalClp: 42980,
      items: [
        { sku: 'POL-NEG-M', nombre: 'Polera básica negra M', cantidad: 1, precioClp: 12990, enOferta: false },
        { sku: 'PLN-GRI-L', nombre: 'Polerón canguro gris L', cantidad: 1, precioClp: 29990, enOferta: false },
      ] as Pedido['items'],
    },
    {
      // Comprado en oferta, entregado hace 20 días: cambio sí, devolución no (salvo falla).
      numero: 'TM-1002', email: 'bruno@example.com', estado: 'entregado', entregadoEn: haceDias(20), totalClp: 20990,
      items: [{ sku: 'PLN-AZU-M', nombre: 'Polerón canguro azul M', cantidad: 1, precioClp: 20990, enOferta: true }] as Pedido['items'],
    },
    {
      // Entregado hace 45 días: fuera de todos los plazos, salvo falla.
      numero: 'TM-1003', email: 'carla@example.com', estado: 'entregado', entregadoEn: haceDias(45), totalClp: 12990,
      items: [{ sku: 'POL-BLA-S', nombre: 'Polera básica blanca S', cantidad: 1, precioClp: 12990, enOferta: false }] as Pedido['items'],
    },
    {
      // Todavía en camino: no hay cambios ni devoluciones hasta que llegue.
      numero: 'TM-1004', email: 'diego@example.com', estado: 'despachado', entregadoEn: null, totalClp: 25980,
      items: [{ sku: 'POL-NEG-L', nombre: 'Polera básica negra L', cantidad: 2, precioClp: 12990, enOferta: false }] as Pedido['items'],
    },
  ];
}

@Injectable()
export class PedidosSeed implements OnApplicationBootstrap {
  private readonly logger = new Logger(PedidosSeed.name);

  constructor(@InjectRepository(Pedido) private readonly pedidos: Repository<Pedido>) {}

  onApplicationBootstrap() {
    return this.sembrar();
  }

  // Agrega los pedidos de demo que falten; no toca los que ya existen.
  async sembrar() {
    let nuevos = 0;
    for (const pedido of pedidosDemo()) {
      if (await this.pedidos.existsBy({ numero: pedido.numero })) continue;
      await this.pedidos.save(this.pedidos.create(pedido)); // cascade: guarda también los items
      nuevos++;
    }
    if (nuevos > 0) this.logger.log(`Pedidos de demo: ${nuevos} nuevos`);
  }
}
