import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

export type ArchivoCne = 'prices' | 'places';

/** Ruta del XML crudo de un día: `crudo/AAAA/MM/DD/{prices|places}.xml.gz`. */
export function rutaCrudo(fechaCne: string, archivo: ArchivoCne, sufijo = ''): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fechaCne);
  if (!m) throw new Error(`Fecha de la CNE mal formada: ${fechaCne}`);
  return `crudo/${m[1]}/${m[2]}/${m[3]}/${archivo}${sufijo}.xml.gz`;
}

export interface CrudoGuardado {
  archivo: ArchivoCne;
  ruta: string;
  /** nuevo: primera copia del día; igual: ya estaba idéntica; variante: distinta, guardada aparte. */
  estado: 'nuevo' | 'igual' | 'variante';
}

const sha8 = (b: Buffer) => createHash('sha256').update(b).digest('hex').slice(0, 8);

/**
 * Guarda comprimidos los bytes EXACTOS que sirvió la CNE (con BOM y lo que traigan), bajo
 * `dir`, para subirlos tal cual a R2. Es la fuente de verdad del historial, así que nunca pisa
 * una copia: si el día ya tiene una distinta, la nueva se guarda aparte con su huella.
 */
export function guardarCrudo(
  dir: string,
  fechaCne: string,
  precios: Buffer,
  ubicaciones: Buffer,
): CrudoGuardado[] {
  const resultado: CrudoGuardado[] = [];
  for (const [archivo, cuerpo] of [
    ['prices', precios],
    ['places', ubicaciones],
  ] as const) {
    let ruta = join(dir, rutaCrudo(fechaCne, archivo));
    let estado: CrudoGuardado['estado'] = 'nuevo';
    if (existsSync(ruta)) {
      if (gunzipSync(readFileSync(ruta)).equals(cuerpo)) {
        resultado.push({ archivo, ruta, estado: 'igual' });
        continue;
      }
      ruta = join(dir, rutaCrudo(fechaCne, archivo, `.${sha8(cuerpo)}`));
      estado = 'variante';
    }
    mkdirSync(dirname(ruta), { recursive: true });
    writeFileSync(ruta, gzipSync(cuerpo, { level: 9 }), { flag: 'wx' });
    resultado.push({ archivo, ruta, estado });
  }
  return resultado;
}
