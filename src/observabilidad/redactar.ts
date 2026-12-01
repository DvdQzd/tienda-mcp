// Lo que escribe un cliente puede traer datos personales. Las trazas viven más que la
// conversación y las lee más gente: antes de guardar un texto, se tapan los datos.
// Es una red de seguridad con expresiones regulares, no una garantía: lo más seguro
// sigue siendo guardar poco (por eso la traza solo guarda una vista previa corta).
const PATRONES: [RegExp, string][] = [
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]'],
  // Tarjetas antes que teléfonos: 13 a 19 dígitos, con o sin espacios o guiones.
  [/\b(?:\d[ -]?){12,18}\d\b/g, '[tarjeta]'],
  // RUT chileno: 12.345.678-9, 12345678-9, 9.876.543-K
  [/\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/g, '[rut]'],
  // Celular chileno: +56 9 1234 5678, 56912345678, 9 1234 5678
  [/(?<![\w+])(?:\+?56[\s-]?)?9[\s-]?\d{4}[\s-]?\d{4}(?!\d)/g, '[telefono]'],
];

export function redactar(texto: string): string {
  return PATRONES.reduce((resultado, [patron, reemplazo]) => resultado.replace(patron, reemplazo), texto);
}

export function vistaPrevia(texto: string | undefined, largo = 200): string | undefined {
  if (!texto) return undefined;
  const limpio = redactar(texto.replace(/\s+/g, ' ').trim());
  return limpio.length > largo ? `${limpio.slice(0, largo)}…` : limpio;
}
