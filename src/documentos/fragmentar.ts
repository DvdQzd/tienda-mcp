export interface Fragmentado {
  titulo: string;
  fragmentos: string[];
}

const MAX_CARACTERES = 1200;

// Divide un documento markdown por secciones (##). Cada fragmento lleva delante
// "Título — Sección": así el embedding y el modelo saben de qué trata, aunque
// el párrafo solo diga "Tienes 30 días...".
export function fragmentar(markdown: string): Fragmentado {
  const lineas = markdown.split('\n');
  const titulo = lineas.find((l) => l.startsWith('# '))?.slice(2).trim() ?? 'Sin título';

  const secciones: { nombre: string; texto: string[] }[] = [];
  for (const linea of lineas) {
    if (linea.startsWith('# ') || linea.startsWith('> ')) continue; // título y notas
    if (linea.startsWith('## ')) {
      secciones.push({ nombre: linea.slice(3).trim(), texto: [] });
    } else if (secciones.length > 0) {
      secciones.at(-1)!.texto.push(linea);
    }
  }

  const fragmentos = secciones.flatMap(({ nombre, texto }) => {
    const encabezado = `${titulo} — ${nombre}`;
    const cuerpo = texto.join('\n').trim();
    if (!cuerpo) return [];
    if (cuerpo.length <= MAX_CARACTERES) return [`${encabezado}\n\n${cuerpo}`];
    // Sección larga: se corta por párrafos, repitiendo el encabezado en cada parte.
    return agruparParrafos(cuerpo).map((parte) => `${encabezado}\n\n${parte}`);
  });

  return { titulo, fragmentos };
}

function agruparParrafos(texto: string): string[] {
  const partes: string[] = [];
  let actual = '';
  for (const parrafo of texto.split(/\n\s*\n/)) {
    if (actual && actual.length + parrafo.length > MAX_CARACTERES) {
      partes.push(actual.trim());
      actual = '';
    }
    actual += `${parrafo}\n\n`;
  }
  if (actual.trim()) partes.push(actual.trim());
  return partes;
}
