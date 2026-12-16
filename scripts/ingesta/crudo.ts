import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

export type ArchivoCne = 'prices' | 'places';

/** Ruta del XML crudo de un día: `crudo/AAAA/MM/DD/{prices|places}[.huella].xml.gz`. */
export function rutaCrudo(fechaCne: string, archivo: ArchivoCne, sufijo = ''): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fechaCne);
  if (!m) throw new Error(`Fecha de la CNE mal formada: ${fechaCne}`);
  return `crudo/${m[1]}/${m[2]}/${m[3]}/${archivo}${sufijo}.xml.gz`;
}

export interface CrudoGuardado {
  archivo: ArchivoCne;
  ruta: string;
  /** nuevo: primera copia del día; igual: ya estaba guardado; variante: distinto, guardado aparte. */
  estado: 'nuevo' | 'igual' | 'variante';
}

const sha8 = (b: Buffer) => createHash('sha256').update(b).digest('hex').slice(0, 8);

/** ¿El archivo comprimido existe y trae exactamente estos bytes? Uno dañado cuenta como distinto. */
function contiene(ruta: string, cuerpo: Buffer): boolean {
  if (!existsSync(ruta)) return false;
  try {
    return gunzipSync(readFileSync(ruta)).equals(cuerpo);
  } catch {
    return false;
  }
}

const temporalDe = (ruta: string) => `${ruta}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;

/**
 * Escribe a un temporal y renombra: un corte a medias no deja una copia truncada. Solo para
 * rutas cuyo nombre lleva la huella del contenido, donde pisar es escribir lo mismo.
 */
function escribirAtomico(ruta: string, cuerpo: Buffer) {
  mkdirSync(dirname(ruta), { recursive: true });
  const temporal = temporalDe(ruta);
  writeFileSync(temporal, gzipSync(cuerpo, { level: 9 }));
  renameSync(temporal, ruta);
}

/**
 * Crea la ruta solo si no existe, de forma atómica (`link` falla si ya existe): dos corridas en
 * paralelo no se pisan. Devuelve false si otro proceso la creó primero.
 */
export function crearSinPisar(ruta: string, cuerpo: Buffer): boolean {
  mkdirSync(dirname(ruta), { recursive: true });
  const temporal = temporalDe(ruta);
  writeFileSync(temporal, gzipSync(cuerpo, { level: 9 }));
  try {
    linkSync(temporal, ruta);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw e;
  } finally {
    unlinkSync(temporal);
  }
}

/**
 * Guarda comprimidos los bytes EXACTOS que sirvió la CNE (con BOM y lo que traigan), bajo
 * `dir`, para subirlos tal cual a R2. Es la fuente de verdad del historial, así que nunca pisa
 * una copia: si el día ya tiene una distinta, la nueva se guarda aparte con su huella, y una
 * variante repetida se reconoce como igual.
 */
export function guardarCrudo(
  dir: string,
  fechaCne: string,
  precios: Buffer,
  ubicaciones: Buffer,
  opciones: { huella?: boolean } = {},
): CrudoGuardado[] {
  const resultado: CrudoGuardado[] = [];
  for (const [archivo, cuerpo] of [
    ['prices', precios],
    ['places', ubicaciones],
  ] as const) {
    if (opciones.huella) {
      // Para R2, donde cada corrida empieza sin copias locales: el nombre lleva la huella del
      // contenido, así que contenido igual cae en la misma llave y distinto en otra. Nada se pisa.
      const ruta = join(dir, rutaCrudo(fechaCne, archivo, `.${sha8(cuerpo)}`));
      if (contiene(ruta, cuerpo)) {
        resultado.push({ archivo, ruta, estado: 'igual' });
      } else {
        escribirAtomico(ruta, cuerpo);
        resultado.push({ archivo, ruta, estado: 'nuevo' });
      }
      continue;
    }
    const canonica = join(dir, rutaCrudo(fechaCne, archivo));
    if (crearSinPisar(canonica, cuerpo)) {
      resultado.push({ archivo, ruta: canonica, estado: 'nuevo' });
      continue;
    }
    if (contiene(canonica, cuerpo)) {
      resultado.push({ archivo, ruta: canonica, estado: 'igual' });
      continue;
    }
    const variante = join(dir, rutaCrudo(fechaCne, archivo, `.${sha8(cuerpo)}`));
    if (contiene(variante, cuerpo)) {
      resultado.push({ archivo, ruta: variante, estado: 'igual' });
      continue;
    }
    escribirAtomico(variante, cuerpo);
    resultado.push({ archivo, ruta: variante, estado: 'variante' });
  }
  return resultado;
}
