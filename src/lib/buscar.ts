// Cómo entiende el buscador lo que se escribe (RF-017): «zapopan jalisco», «cancún»,
// «tijuna», una marca o un código postal. Todo corre en el teléfono, sobre /lugares.json.
import {
  BUSCADOR_LETRAS_DOS_ERRORES,
  BUSCADOR_LETRAS_UN_ERROR,
} from '../../config/parametros.json';
import { plano } from './presentacion';

export interface Opcion {
  nombre: string;
  donde: string;
  ruta: string;
  /** Palabras con que se encuentra, ya sin acentos: el nombre y sus apodos. */
  clave: string;
  /** Palabras que ayudan a precisar pero no bastan solas: el estado de un municipio. */
  contexto: string;
  n: number;
}

export interface Lugares {
  /** [clave, nombre, slug] */
  estados: [string, string, string][];
  /** [clave del estado, nombre, slug, gasolineras] */
  municipios: [string, string, string, number][];
  /** [nombre, qué es, ruta, palabras] */
  paginas: [string, string, string, string][];
}

/** [clave del estado, slug del municipio, códigos separados por espacio] */
export type Codigos = [string, string, string][];

const APODOS_ESTADO: Record<string, string> = {
  '01': 'ags',
  '02': 'bc',
  '03': 'bcs',
  '07': 'chis',
  '09': 'cdmx df distrito federal',
  '10': 'dgo',
  '11': 'gto',
  '12': 'gro',
  '13': 'hgo',
  '15': 'edomex estado de mexico',
  '19': 'nl',
  '22': 'qro',
  '23': 'qroo',
  '24': 'slp',
  '28': 'tamps',
};

/** Ciudades que la gente busca y no se llaman como su municipio. */
const CIUDADES: Record<string, string[]> = {
  '03/los-cabos': ['Cabo San Lucas', 'San José del Cabo'],
  '04/carmen': ['Ciudad del Carmen'],
  '08/juarez': ['Ciudad Juárez'],
  '12/zihuatanejo-de-azueta': ['Ixtapa'],
  '18/bahia-de-banderas': ['Nuevo Vallarta', 'Bucerías'],
  '20/san-pedro-mixtepec-318': ['Puerto Escondido'],
  '23/benito-juarez': ['Cancún'],
  '23/othon-p-blanco': ['Chetumal'],
  '25/ahome': ['Los Mochis'],
  '26/cajeme': ['Ciudad Obregón'],
  '27/centro': ['Villahermosa'],
  '28/el-mante': ['Ciudad Mante'],
  '28/victoria': ['Ciudad Victoria'],
};

const VACIAS = new Set(
  'de del la las el los en y a ciudad municipio estado gasolina gasolinas gasolinera gasolineras precio precios hoy'.split(
    ' ',
  ),
);

const palabras = (t: string) =>
  plano(t)
    .split(/[^a-z0-9ñ]+/)
    .filter(Boolean)
    .map((p) => (p === 'cd' ? 'ciudad' : p));

export function opcionesDe(d: Lugares): Opcion[] {
  const estado = new Map(d.estados.map((e) => [e[0], e]));
  const lista: Opcion[] = d.estados.map(([cve, nombre, slug]) => ({
    nombre,
    donde: 'Estado',
    ruta: `/gasolineras/${slug}/`,
    clave: `${palabras(nombre).join(' ')} ${APODOS_ESTADO[cve] ?? ''}`.trim(),
    contexto: '',
    n: Infinity,
  }));
  for (const [cve, nombre, slug, n] of d.municipios) {
    const e = estado.get(cve);
    if (!e) continue;
    const base = {
      donde: e[1],
      ruta: `/gasolineras/${e[2]}/${slug}/`,
      contexto: `${palabras(e[1]).join(' ')} ${APODOS_ESTADO[cve] ?? ''}`.trim(),
      n,
    };
    lista.push({ ...base, nombre, clave: palabras(nombre).join(' ') });
    for (const ciudad of CIUDADES[`${cve}/${slug}`] ?? [])
      lista.push({
        ...base,
        nombre: ciudad,
        donde: `${nombre}, ${e[1]}`,
        clave: palabras(ciudad).join(' '),
      });
  }
  // Tras publicar, el borde puede servir un rato el archivo anterior, que no trae `paginas`.
  for (const [nombre, donde, ruta, clave] of d.paginas ?? []) {
    // «oxxogas» y «g 500» también son su marca.
    const junto = nombre.replaceAll(' ', '');
    const separado = nombre.replace(/([a-z])(\d)/i, '$1 $2');
    const todas = new Set(palabras(`${clave} ${junto} ${separado}`));
    lista.push({ nombre, donde, ruta, clave: [...todas].join(' '), contexto: '', n: 0 });
  }
  return lista;
}

/** Letras de diferencia, contando como una dos letras vecinas cambiadas de lugar. */
export function diferencias(a: string, b: string): number {
  let [antes, fila] = [[] as number[], Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const nueva = [i];
    for (let j = 1; j <= b.length; j++) {
      const igual = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(fila[j]! + 1, nueva[j - 1]! + 1, fila[j - 1]! + igual);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        v = Math.min(v, antes[j - 2]! + 1);
      nueva.push(v);
    }
    [antes, fila] = [fila, nueva];
  }
  return fila[b.length]!;
}

/** Con pocas letras cualquier palabra se parece a otra: ahí no se corrige. */
const tolera = (p: string) =>
  p.length < BUSCADOR_LETRAS_UN_ERROR ? 0 : p.length < BUSCADOR_LETRAS_DOS_ERRORES ? 1 : 2;

const empieza = (texto: string, p: string) => ` ${texto}`.includes(` ${p}`);
const seParece = (texto: string, p: string) =>
  empieza(texto, p) ||
  (tolera(p) > 0 &&
    texto
      .split(' ')
      // La misma primera letra: casi nadie se equivoca en ella, y evita parecidos sin sentido.
      .some((t) => t[0] === p[0] && diferencias(p, t) <= tolera(p)));

type Coincide = (texto: string, palabra: string) => boolean;

/** Cada palabra está en el nombre o en su estado, y al menos una en el nombre. */
function encontrar(opciones: Opcion[], buscadas: string[], coincide: Coincide) {
  if (buscadas.length === 0) return [];
  const junto = buscadas.join(' ');
  return opciones
    .flatMap((o) => {
      const enNombre = buscadas.filter((p) => coincide(o.clave, p)).length;
      if (enNombre === 0) return [];
      if (!buscadas.every((p) => coincide(o.clave, p) || coincide(o.contexto, p))) return [];
      const orden = o.clave.startsWith(junto) ? 0 : enNombre === buscadas.length ? 1 : 2;
      return [{ o, orden }];
    })
    .sort((a, b) => a.orden - b.orden || (a.o.n === b.o.n ? 0 : b.o.n - a.o.n))
    .map((x) => x.o);
}

/** Primero lo que empieza como se escribió; si no hay, sin palabras de relleno; al final, parecidos. */
export function buscar(opciones: Opcion[], texto: string, maximo: number): Opcion[] {
  const todas = palabras(texto);
  const utiles = todas.filter((p) => !VACIAS.has(p));
  for (const [lista, coincide] of [
    [todas, empieza],
    [utiles, empieza],
    [utiles, seParece],
  ] as [string[], Coincide][]) {
    const r = encontrar(opciones, lista, coincide);
    if (r.length > 0) {
      const vistas = new Set<string>();
      return r.filter((o) => !vistas.has(o.ruta) && vistas.add(o.ruta)).slice(0, maximo);
    }
  }
  return [];
}

/** Lo escrito es un código postal, completo o a medias («72501», «C.P. 725»). */
export function codigoEn(texto: string): string | null {
  return plano(texto).match(/^(?:c\.? ?p\.? ?)?(\d{3,5})$/)?.[1] ?? null;
}

/** Cinco cifras son siempre un código postal; menos pueden ser un nombre («2027», «500»). */
export function codigoBuscado(opciones: Opcion[], texto: string): string | null {
  const codigo = codigoEn(texto);
  return codigo?.length === 5 || buscar(opciones, texto, 1).length === 0 ? codigo : null;
}

/**
 * Los municipios de un código postal. No se conoce el de todas las gasolineras: si nadie tiene el
 * código completo, valen los que empiezan con las mismas tres cifras, y se dice así.
 */
export function buscarCodigo(
  opciones: Opcion[],
  estados: Lugares['estados'],
  codigos: Codigos,
  codigo: string,
  maximo: number,
): Opcion[] {
  const slug = new Map(estados.map((e) => [e[0], e[2]]));
  const porRuta = new Map([...opciones].reverse().map((o) => [o.ruta, o]));
  const con = (inicio: string) =>
    codigos
      .flatMap(([cve, mun, lista]) => {
        const n = lista.split(' ').filter((c) => c.startsWith(inicio)).length;
        const o = porRuta.get(`/gasolineras/${slug.get(cve)}/${mun}/`);
        return n > 0 && o ? [{ o, n }] : [];
      })
      .sort((a, b) => b.n - a.n || b.o.n - a.o.n)
      .slice(0, maximo)
      .map(({ o }) => ({
        ...o,
        donde: `${o.donde}, C.P. ${inicio}${inicio.length < 5 ? '…' : ''}`,
      }));
  const exactos = con(codigo);
  return exactos.length > 0 ? exactos : con(codigo.slice(0, 3));
}
