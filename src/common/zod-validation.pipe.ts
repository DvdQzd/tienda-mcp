import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

// Valida el body con un schema de Zod: el mismo Zod que usamos para env y para las tools.
export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    const resultado = this.schema.safeParse(value);
    if (!resultado.success) {
      throw new BadRequestException(
        resultado.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`),
      );
    }
    return resultado.data;
  }
}
