// La capa de municipios del Marco Geoestadístico del INEGI: dónde está (R2 o una carpeta local),
// qué huellas debe tener (config/geografia.json) y cómo se lee. Un archivo con otra huella detiene
// todo antes de escribir: un .dbf o un .prj distinto asignaría municipios equivocados sin avisar.
// Fuente: INEGI, Marco Geoestadístico Integrado 2025.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { leerPrj, type ParametrosLcc } from './lcc.ts';
import { crearIndice, type Indice } from './municipios.ts';
import { codificacionDeCpg, leerDbf, leerShp } from './shp.ts';

const TIPOS = ['shp', 'dbf', 'prj', 'cpg'] as const;
type Tipo = (typeof TIPOS)[number];

export interface ArchivoCapa {
  llave: string; // llave del objeto en R2, comprimido con gzip
  sha256: string; // del contenido sin comprimir
}

export interface ConfigGeo {
  marco: string;
  fuente: string;
  bucket: string;
  archivos: Record<Tipo, ArchivoCapa>;
  municipios: number; // conteo esperado en la capa
  entidades: Record<string, string>; // cve_ent -> nombre oficial (de 00ent.dbf del mismo Marco)
}

export interface Capa {
  marco: string;
  huella: string;
  prj: ParametrosLcc;
  indice: Indice;
  entidades: { cveEnt: string; nombre: string }[];
  municipios: { cvegeo: string; cveEnt: string; cveMun: string; nombre: string }[];
}

/** Devuelve los bytes de un archivo de la capa, comprimido o no. */
export type Obtener = (llave: string) => Promise<Uint8Array>;

const texto = (v: unknown, nombre: string) => {
  if (typeof v !== 'string' || v.trim() === '')
    throw new Error(`config/geografia.json: falta ${nombre}.`);
  return v;
};

export function leerConfigGeo(json: string): ConfigGeo {
  const d = JSON.parse(json) as Record<string, unknown>;
  if (typeof d !== 'object' || d === null)
    throw new Error('config/geografia.json no es un objeto.');
  const marco = texto(d.marco, 'marco');
  if (!/^[a-z0-9-]+$/.test(marco)) throw new Error('config/geografia.json: marco mal formado.');
  const archivos = d.archivos as Record<string, { llave?: unknown; sha256?: unknown }> | undefined;
  if (typeof archivos !== 'object' || archivos === null)
    throw new Error('config/geografia.json: falta archivos.');
  const leidos = {} as Record<Tipo, ArchivoCapa>;
  for (const t of TIPOS) {
    const a = archivos[t];
    const llave = texto(a?.llave, `archivos.${t}.llave`);
    const sha256 = texto(a?.sha256, `archivos.${t}.sha256`);
    if (!/^[0-9a-f]{64}$/.test(sha256))
      throw new Error(`config/geografia.json: la huella de ${t} no es un SHA-256.`);
    leidos[t] = { llave, sha256 };
  }
  const municipios = d.municipios;
  if (typeof municipios !== 'number' || !Number.isInteger(municipios) || municipios <= 0)
    throw new Error('config/geografia.json: municipios debe ser un entero positivo.');
  const entidades = d.entidades as Record<string, unknown> | undefined;
  if (typeof entidades !== 'object' || entidades === null || Object.keys(entidades).length === 0)
    throw new Error('config/geografia.json: falta entidades.');
  for (const [cve, nombre] of Object.entries(entidades)) {
    if (!/^\d{2}$/.test(cve)) throw new Error(`config/geografia.json: clave de estado ${cve}.`);
    texto(nombre, `entidades.${cve}`);
  }
  return {
    marco,
    fuente: texto(d.fuente, 'fuente'),
    bucket: texto(d.bucket, 'bucket'),
    archivos: leidos,
    municipios,
    entidades: entidades as Record<string, string>,
  };
}

/** Una sola huella para la capa: SHA-256 de las cuatro huellas, en orden fijo. */
export function huellaDe(c: ConfigGeo): string {
  const lineas = TIPOS.map((t) => `${t}:${c.archivos[t].sha256}`).join('\n');
  return createHash('sha256').update(lineas).digest('hex');
}

const esGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

/** Archivos de una carpeta local: `00mun.shp` o `00mun.shp.gz` (para --sqlite y para medir). */
export function desdeCarpeta(dir: string): Obtener {
  return async (llave) => {
    const nombre = basename(llave);
    const sinGz = nombre.replace(/\.gz$/, '');
    for (const n of [nombre, sinGz]) {
      const ruta = join(dir, n);
      if (existsSync(ruta)) return readFileSync(ruta);
    }
    throw new Error(`No está ${sinGz} en la carpeta de la capa.`);
  };
}

/**
 * Objetos de R2 por la API REST de Cloudflare (la misma ruta que usa `cf r2 objects get`). La
 * llave va con sus diagonales tal cual. Los errores dan el estado HTTP, nunca el token.
 */
export function desdeR2(o: {
  cuenta: string;
  token: string;
  bucket: string;
  fetch?: typeof fetch;
}): Obtener {
  const pedir = o.fetch ?? fetch;
  return async (llave) => {
    const ruta = llave.split('/').map(encodeURIComponent).join('/');
    const url = `https://api.cloudflare.com/client/v4/accounts/${o.cuenta}/r2/buckets/${o.bucket}/objects/${ruta}`;
    const r = await pedir(url, { headers: { authorization: `Bearer ${o.token}` } });
    if (!r.ok) throw new Error(`R2 respondió ${r.status} al pedir ${llave}.`);
    return new Uint8Array(await r.arrayBuffer());
  };
}

/** Baja los cuatro archivos, verifica cada huella y arma el índice de municipios. */
export async function cargarCapa(c: ConfigGeo, obtener: Obtener): Promise<Capa> {
  const contenido = {} as Record<Tipo, Uint8Array>;
  for (const t of TIPOS) {
    const crudo = await obtener(c.archivos[t].llave);
    const b = esGzip(crudo) ? new Uint8Array(gunzipSync(crudo)) : crudo;
    const sha = createHash('sha256').update(b).digest('hex');
    if (sha !== c.archivos[t].sha256)
      throw new Error(
        `La huella de ${c.archivos[t].llave} no coincide con config/geografia.json: no se escribe nada.`,
      );
    contenido[t] = b;
  }
  const decodificar = (b: Uint8Array) => new TextDecoder('utf-8').decode(b);
  const prj = leerPrj(decodificar(contenido.prj));
  const atributos = leerDbf(contenido.dbf, codificacionDeCpg(decodificar(contenido.cpg)));
  const indice = crearIndice(leerShp(contenido.shp), atributos);
  if (indice.length !== c.municipios)
    throw new Error(
      `La capa trae ${indice.length} municipios y config/geografia.json espera ${c.municipios}.`,
    );
  const municipios = indice.map((e, i) => {
    const nombre = atributos[i]!.NOMGEO ?? '';
    if (nombre === '') throw new Error(`El municipio ${e.cvegeo} no trae nombre.`);
    return { cvegeo: e.cvegeo, cveEnt: e.cveEnt, cveMun: e.cveMun, nombre };
  });
  const conMunicipio = new Set(municipios.map((m) => m.cveEnt));
  for (const cve of conMunicipio)
    if (!(cve in c.entidades))
      throw new Error(`La capa trae municipios del estado ${cve}, que no está en la config.`);
  for (const cve of Object.keys(c.entidades))
    if (!conMunicipio.has(cve))
      throw new Error(`El estado ${cve} de la config no tiene municipios en la capa.`);
  const entidades = Object.entries(c.entidades)
    .map(([cveEnt, nombre]) => ({ cveEnt, nombre }))
    .sort((a, b) => a.cveEnt.localeCompare(b.cveEnt));
  return { marco: c.marco, huella: huellaDe(c), prj, indice, entidades, municipios };
}
