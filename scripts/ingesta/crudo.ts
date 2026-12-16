import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

/** Ruta del XML crudo de un día: `crudo/AAAA/MM/DD/{prices|places}.xml.gz`. */
export function rutaCrudo(fechaCne: string, archivo: 'prices' | 'places'): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fechaCne);
  if (!m) throw new Error(`Fecha de la CNE mal formada: ${fechaCne}`);
  return `crudo/${m[1]}/${m[2]}/${m[3]}/${archivo}.xml.gz`;
}

/**
 * Guarda comprimidos los dos archivos del día bajo `dir` (que luego se sube tal cual a R2).
 * Es la fuente de verdad para reconstruir el historial: se guarda antes de cualquier otra cosa.
 */
export function guardarCrudo(
  dir: string,
  fechaCne: string,
  preciosXml: string,
  ubicacionesXml: string,
): string[] {
  const archivos: string[] = [];
  for (const [nombre, xml] of [
    ['prices', preciosXml],
    ['places', ubicacionesXml],
  ] as const) {
    const destino = join(dir, rutaCrudo(fechaCne, nombre));
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, gzipSync(Buffer.from(xml, 'utf8'), { level: 9 }));
    archivos.push(destino);
  }
  return archivos;
}
