// El extracto del DENUE del INEGI: qué columnas lleva (lista cerrada), cómo se arma desde el archivo
// masivo, dónde vive (R2, con su huella en config/directorio.json) y cómo se lee. Del archivo del
// INEGI solo se copian la clase 468411 (gasolina y diésel al por menor) y la dirección: nunca la
// razón social, el nombre del establecimiento ni los datos de contacto (RN-03). Un extracto con otra
// huella detiene todo antes de escribir. Los errores citan la línea, nunca su contenido.
// Fuente: INEGI, Directorio Estadístico Nacional de Unidades Económicas (DENUE).
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import type { Obtener } from '../geografia/capa.ts';

/** Columnas del extracto, en orden. El lector exige exactamente estas. */
export const COLUMNAS_EXTRACTO = [
  'cve_ent',
  'cve_mun',
  'tipo_vial',
  'nom_vial',
  'numero_ext',
  'tipo_asent',
  'nomb_asent',
  'cod_postal',
  'latitud',
  'longitud',
] as const;

/** Clase SCIAN del DENUE para gasolina y diésel al por menor. */
const CLASE_GASOLINERAS = '468411';

export interface UnidadDenue {
  cveEnt: string;
  cveMun: string;
  tipoVial: string | null;
  calle: string | null;
  numero: string | null;
  tipoAsent: string | null;
  colonia: string | null;
  cp: string | null;
  lat: number;
  lon: number;
}

export interface ConfigDirectorio {
  edicion: string;
  fuente: string;
  bucket: string;
  llave: string; // llave del objeto en R2, comprimido con gzip
  sha256: string; // del contenido sin comprimir
  filas: number; // unidades esperadas en el extracto
}

const texto = (v: unknown, nombre: string) => {
  if (typeof v !== 'string' || v.trim() === '')
    throw new Error(`config/directorio.json: falta ${nombre}.`);
  return v;
};

export function leerConfigDirectorio(json: string): ConfigDirectorio {
  const d = JSON.parse(json) as Record<string, unknown>;
  if (typeof d !== 'object' || d === null)
    throw new Error('config/directorio.json no es un objeto.');
  const edicion = texto(d.edicion, 'edicion');
  if (!/^[a-z0-9-]+$/.test(edicion))
    throw new Error('config/directorio.json: edicion mal formada.');
  const sha256 = texto(d.sha256, 'sha256');
  if (!/^[0-9a-f]{64}$/.test(sha256))
    throw new Error('config/directorio.json: sha256 no es un SHA-256.');
  const filas = d.filas;
  if (typeof filas !== 'number' || !Number.isInteger(filas) || filas <= 0)
    throw new Error('config/directorio.json: filas debe ser un entero positivo.');
  return {
    edicion,
    fuente: texto(d.fuente, 'fuente'),
    bucket: texto(d.bucket, 'bucket'),
    llave: texto(d.llave, 'llave'),
    sha256,
    filas,
  };
}

/**
 * Campos de una línea CSV (RFC 4180). Devuelve null si una comilla queda abierta (el registro sigue
 * en la línea siguiente) y una lista vacía si la línea está mal formada: una comilla que no abre ni
 * cierra un campo.
 */
function campos(linea: string): string[] | null {
  const salida: string[] = [];
  let actual = '';
  let enComillas = false;
  let citado = false; // el campo actual empezó con comilla
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i]!;
    if (enComillas) {
      if (c === '"' && linea[i + 1] === '"') {
        actual += '"';
        i++;
      } else if (c === '"') {
        enComillas = false;
        if (i + 1 < linea.length && linea[i + 1] !== ',' && linea[i + 1] !== '\r') return [];
      } else actual += c;
    } else if (c === '"') {
      if (actual !== '' || citado) return [];
      enComillas = true;
      citado = true;
    } else if (c === ',') {
      salida.push(actual);
      actual = '';
      citado = false;
    } else if (c !== '\r' || i !== linea.length - 1) actual += c;
  }
  if (enComillas) return null;
  salida.push(actual);
  return salida;
}

const VACIOS = new Set([
  '',
  'NINGUNO',
  'NINGUNA',
  'SN',
  'S/N',
  'SIN NUMERO',
  'SIN NÚMERO',
  'SIN NOMBRE',
  'NA',
  'N/A',
  '0',
  '.',
  '-',
  'OTRO(ESPECIFIQUE)',
]);

/** Texto del DENUE sin espacios de más; los valores que significan «no hay» pasan a null. */
function limpio(v: string | undefined): string | null {
  const t = (v ?? '').replace(/\s+/g, ' ').trim();
  return VACIOS.has(t.toUpperCase()) ? null : t;
}

/** Mayúsculas sin acentos ni signos, para comparar textos del DENUE entre sí. */
function normal(t: string): string {
  return t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9Ñ]+/g, ' ')
    .trim();
}

// Formas societarias ya normalizadas («S.A. de C.V.» queda «S A DE C V»).
const SOCIETARIA =
  /(^| )(S A( B| P I)?( DE C V)?|SA DE CV|SAPI|SA|S DE R L( DE C V| MI)?|S DE RL|RL|S P R( DE R ?[LI])?|SPR( DE R[LI])?|S C( DE R L| L| P)?|SC|A C|AC|SOCIEDAD (ANONIMA|COOPERATIVA|CIVIL|DE RESPONSABILIDAD))( |$)/;

// Palabras que no cuentan al comparar con un nombre: partículas, letras sueltas y genéricos del
// giro o de la forma societaria.
const NO_CUENTAN = new Set([
  'DE',
  'DEL',
  'LA',
  'LAS',
  'LOS',
  'EL',
  'Y',
  'E',
  'EN',
  'AL',
  'A',
  'GASOLINERA',
  'GASOLINERIA',
  'GASOLINERAS',
  'SERVICIO',
  'SERVICIOS',
  'ESTACION',
  'GAS',
  'COMBUSTIBLE',
  'COMBUSTIBLES',
  'GRUPO',
  'SA',
  'CV',
  'RL',
  'SAPI',
  'SPR',
  'SC',
  'AC',
  'SOCIEDAD',
]);

const palabras = (t: string) =>
  new Set(t.split(' ').filter((w) => w.length > 1 && !NO_CUENTAN.has(w)));

/**
 * El DENUE trae calles y colonias capturadas con la razón social o el nombre del establecimiento
 * (revisiones de privacidad y de la punta, 2026-12-17). Se descarta el campo que trae una forma
 * societaria, que es igual a uno de los dos nombres, o que comparte con alguno dos palabras o más
 * (sin partículas ni genéricos): así cae aunque esté en otro orden, truncado o dentro de un texto
 * más largo. Se pierden también topónimos que el establecimiento usa de nombre («Las Palmas»
 * compartido con «Gasolinera Las Palmas» sí se queda: es una sola palabra); se pierde una
 * dirección, nunca se publica un nombre (RN-03). Los nombres se comparan en memoria y no se copian.
 */
function sinNombres(
  campo: string | null,
  nombres: readonly string[],
  razonDePersona: string,
  difuso = false,
): string | null {
  if (campo === null) return null;
  const c = normal(campo);
  if (SOCIETARIA.test(c)) return null;
  // Fragmento de dos palabras o más de una razón social sin forma societaria (puede ser una
  // persona física), aunque sea un topónimo («DE LA ROSA»).
  if (razonDePersona !== '' && c.includes(' ') && ` ${razonDePersona} `.includes(` ${c} `))
    return null;
  const pc = [...palabras(c)];
  for (const n of nombres) {
    if (n === '') continue;
    // Igual, o el nombre completo dentro del campo (como palabras, o suelto si es largo).
    if (
      c === n ||
      (n.length >= 5 && ` ${c} `.includes(` ${n} `)) ||
      (n.length >= 10 && c.includes(n))
    )
      return null;
    // Dos palabras o más en común, en cualquier orden; una palabra del campo de 3 letras o más
    // que empieza una del nombre cuenta (nombre cortado a media palabra: «MARIA LOPE»).
    const pn = [...palabras(n)];
    const comunes = pc.filter((w) =>
      pn.some((x) => x === w || (w.length >= 3 && x.startsWith(w)) || (difuso && casiIgual(w, x))),
    );
    if (comunes.length >= 2) return null;
  }
  return campo;
}

/** Una letra de diferencia (cambiada, de más o de menos) entre palabras de 5 letras o más. */
function casiIgual(a: string, b: string): boolean {
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  // Tras la primera diferencia: una letra cambiada, una de más en `a` o una de más en `b`.
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    a.slice(i + 1) === b.slice(i) ||
    a.slice(i) === b.slice(i + 1)
  );
}

/**
 * Calle o colonia sin el nombre de `razonSocial`, con las mismas reglas que el extracto y además
 * una letra de diferencia por palabra (erratas de captura; revisión de privacidad del 2026-12-17).
 * Para
 * cruzarla con la razón social de la CNE de la estación emparejada (revisión del 2026-12-17): el
 * DENUE a veces no trae razón social y el nombre del permisionario llega en la colonia. La razón
 * social se compara en memoria y no se devuelve ni se copia.
 */
export function sinRazonSocial(campo: string | null, razonSocial: string): string | null {
  const razon = normal(razonSocial);
  return sinNombres(campo, [nombreBase(razonSocial)], SOCIETARIA.test(razon) ? '' : razon, true);
}

/** Razón social o nombre normalizados, sin la forma societaria del final. */
function nombreBase(v: string | undefined): string {
  let n = normal(v ?? '');
  for (
    let m = n.match(SOCIETARIA);
    m && m.index !== undefined && m.index + m[0].length >= n.length;
    m = n.match(SOCIETARIA)
  )
    n = n.slice(0, m.index).trim();
  return n;
}

const clave = (v: string | undefined, largo: number) => {
  const t = (v ?? '').trim();
  return /^\d+$/.test(t) && t.length <= largo ? t.padStart(largo, '0') : null;
};

function coordenada(v: string | undefined): number | null {
  const n = Number((v ?? '').trim());
  return (v ?? '').trim() !== '' && Number.isFinite(n) && n !== 0 ? n : null;
}

/**
 * Lee el archivo masivo del INEGI línea por línea (ya decodificado de latin1) y junta las unidades
 * de la clase 468411 con su dirección saneada. La primera línea es el encabezado.
 */
export function crearExtractor() {
  const unidades: UnidadDenue[] = [];
  let indice: Map<string, number> | null = null;
  let pendiente = '';
  let linea = 0;
  // raz_social y nom_estab solo se leen para descartar calles y colonias que los repiten.
  const USADAS = ['codigo_act', 'raz_social', 'nom_estab', ...COLUMNAS_EXTRACTO];
  return {
    unidades,
    linea(l: string) {
      linea++;
      const registro = pendiente === '' ? l : `${pendiente}\n${l}`;
      const f = campos(registro);
      if (f === null) {
        pendiente = registro;
        return;
      }
      pendiente = '';
      if (f.length === 0)
        throw new Error(`El archivo del INEGI está mal formado en la línea ${linea}.`);
      if (indice === null) {
        indice = new Map(f.map((k, i) => [k.trim(), i]));
        for (const c of USADAS)
          if (!indice.has(c)) throw new Error(`El archivo del INEGI no trae la columna ${c}.`);
        return;
      }
      if (f.length === 1 && f[0] === '') return; // línea vacía
      const v = (c: string) => f[indice!.get(c)!];
      if ((v('codigo_act') ?? '').trim() !== CLASE_GASOLINERAS) return;
      const lat = coordenada(v('latitud'));
      const lon = coordenada(v('longitud'));
      const cveEnt = clave(v('cve_ent'), 2);
      const cveMun = clave(v('cve_mun'), 3);
      if (lat === null || lon === null || cveEnt === null || cveMun === null) return;
      const cp = (v('cod_postal') ?? '').trim();
      const nombres = [nombreBase(v('raz_social')), nombreBase(v('nom_estab'))];
      const razon = normal(v('raz_social') ?? '');
      const razonDePersona = SOCIETARIA.test(razon) ? '' : razon;
      unidades.push({
        cveEnt,
        cveMun,
        tipoVial: limpio(v('tipo_vial')),
        calle: sinNombres(limpio(v('nom_vial')), nombres, razonDePersona),
        numero: limpio(v('numero_ext')),
        tipoAsent: limpio(v('tipo_asent')),
        colonia: sinNombres(limpio(v('nomb_asent')), nombres, razonDePersona),
        cp: /^\d{5}$/.test(cp) ? cp : null,
        lat,
        lon,
      });
    },
    /** Falla si el archivo terminó con una comilla abierta. */
    terminar() {
      if (pendiente !== '')
        throw new Error(`Comillas sin cerrar desde antes de la línea ${linea}.`);
      if (indice === null) throw new Error('El archivo del INEGI está vacío.');
    },
  };
}

const celda = (v: string | number | null) => {
  const t = v === null ? '' : String(v);
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/** El extracto como CSV en UTF-8, con el encabezado de COLUMNAS_EXTRACTO y fin de línea \n. */
export function escribirExtracto(unidades: readonly UnidadDenue[]): string {
  const filas = unidades.map((u) =>
    [u.cveEnt, u.cveMun, u.tipoVial, u.calle, u.numero, u.tipoAsent, u.colonia, u.cp, u.lat, u.lon]
      .map(celda)
      .join(','),
  );
  return [COLUMNAS_EXTRACTO.join(','), ...filas].join('\n') + '\n';
}

/** Lee un extracto. Exige el encabezado exacto: una columna de más o de menos lo rechaza. */
export function leerExtracto(t: string): UnidadDenue[] {
  const lineas = t.split('\n');
  if (lineas.at(-1) === '') lineas.pop();
  if (lineas[0] !== COLUMNAS_EXTRACTO.join(','))
    throw new Error('El extracto no tiene el encabezado esperado: no se lee.');
  return lineas.slice(1).map((l, i) => {
    const f = campos(l);
    const n = i + 2;
    if (f === null || f.length !== COLUMNAS_EXTRACTO.length)
      throw new Error(`El extracto está mal formado en la línea ${n}.`);
    const [cveEnt, cveMun, tipoVial, calle, numero, tipoAsent, colonia, cp, lat, lon] = f as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const la = Number(lat);
    const lo = Number(lon);
    if (
      !/^\d{2}$/.test(cveEnt) ||
      !/^\d{3}$/.test(cveMun) ||
      (cp !== '' && !/^\d{5}$/.test(cp)) ||
      lat === '' ||
      lon === '' ||
      !Number.isFinite(la) ||
      !Number.isFinite(lo)
    )
      throw new Error(`El extracto trae un valor inválido en la línea ${n}.`);
    const o = (v: string) => (v === '' ? null : v);
    return {
      cveEnt,
      cveMun,
      tipoVial: o(tipoVial),
      calle: o(calle),
      numero: o(numero),
      tipoAsent: o(tipoAsent),
      colonia: o(colonia),
      cp: o(cp),
      lat: la,
      lon: lo,
    };
  });
}

const esGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

/** Baja el extracto, verifica su huella y su conteo, y lo lee. */
export async function cargarExtracto(
  c: ConfigDirectorio,
  obtener: Obtener,
): Promise<UnidadDenue[]> {
  const crudo = await obtener(c.llave);
  const b = esGzip(crudo) ? new Uint8Array(gunzipSync(crudo)) : crudo;
  if (createHash('sha256').update(b).digest('hex') !== c.sha256)
    throw new Error(
      `La huella de ${c.llave} no coincide con config/directorio.json: no se escribe nada.`,
    );
  const unidades = leerExtracto(new TextDecoder('utf-8', { fatal: true }).decode(b));
  if (unidades.length !== c.filas)
    throw new Error(
      `El extracto trae ${unidades.length} unidades y config/directorio.json espera ${c.filas}.`,
    );
  return unidades;
}
