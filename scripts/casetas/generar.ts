// Arma src/lib/casetas/: rutas.json (kilómetros y casetas entre ciudades), trazos.json (la línea de cada
// ruta para el mapa) y populares.json (el detalle de las rutas con página). Se corre a mano, una vez por
// edición de la Red Nacional de Caminos; no toca nada remoto. Tarda unos minutos.
//
//   node --max-old-space-size=12000 scripts/casetas/generar.ts --red rnc2026.gpkg --edicion 2026
//
// La edición 2026 se baja gratis del INEGI (1.2 GB, zip):
//   https://www.inegi.org.mx/contenidos/productos/prod_serv/contenidos/espanol/bvinegi/productos/geografia/caminos/2026/794551207567_gpk.zip
// Con --comparar <archivo> no escribe: contrasta con rutas de otra fuente, {"a_b": {"km", "pesos"}}.
// Con --detalle <archivo> guarda además por qué casetas pasa cada ruta, para revisarlas.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { distanciaM } from '../directorio/emparejar.ts';
import { DOBLES, EXCLUIDAS, INVERTIDOS, nombreCaseta } from './correcciones.ts';
import { fallasDe, type LimitesRuta, type RutaRevisada } from './freno.ts';
import { Caminos } from './grafo.ts';
import { cobrosDe } from './peaje.ts';
import { leerRed, type PesosRuta } from './red.ts';
import { Dibujo, separacion, simplificar } from './trazo.ts';
import { PARES } from '../../src/lib/casetas/pares.ts';
import type { Sentido } from '../../src/lib/casetas/populares.ts';
import { trazoEntre } from '../../src/lib/casetas/trazos.ts';
import { enMapa } from '../../src/lib/mapa-estados.ts';

const { values: o } = parseArgs({
  options: {
    red: { type: 'string' },
    edicion: { type: 'string' },
    comparar: { type: 'string' },
    detalle: { type: 'string' },
  },
  args: process.argv.slice(2).filter((a) => a !== '--'),
});
if (!o.red || !/^\d{4}$/.test(o.edicion ?? '')) throw new Error('Faltan --red o --edicion.');
const n = JSON.parse(readFileSync('config/parametros.json', 'utf8')) as PesosRuta &
  LimitesRuta &
  Record<
    | 'CASETAS_TARIFA_ANIOS'
    | 'CASETAS_DIFERENCIA_PESOS'
    | 'RUTA_CIUDAD_PASO_KM'
    | 'RUTA_TRAZO_MAX_KM',
    number
  >;

type Fila = [slug: string, nombre: string, ent: string, lat: number, lon: number];
const ciudades = JSON.parse(readFileSync('src/lib/casetas/ciudades.json', 'utf8')) as Fila[];
const aislada = (x: string, y: string) => x === '03' && y !== '02' && y !== '03';
const porTierra = (a: Fila, b: Fila) => !aislada(a[2], b[2]) && !aislada(b[2], a[2]);

const red = leerRed(o.red, n, { excluidas: EXCLUIDAS, invertidos: INVERTIDOS, dobles: DOBLES }, 1);
const caminos = new Caminos(red.lon.length, red.tramos, red.maniobras);
const casetaDe = (camino: number[]) => camino.flatMap((t) => red.plazas.get(t) ?? []);
const extremos = new Map(red.tramos.map((t) => [t.id, t]));
/** Los cruces por los que pasa un camino, en orden. */
function crucesDe(inicio: number, camino: number[]): number[] {
  const lista = [inicio];
  for (const id of camino) {
    const t = extremos.get(id)!;
    lista.push(t.a === lista.at(-1) ? t.b : t.a);
  }
  return lista;
}
const puntoDe = (x: number) => enMapa(red.lat[x]!, red.lon[x]!);

// El cruce de cada ciudad: el más cercano a su centro al que se llega desde la red y del que se sale.
/** Qué cruces se alcanzan desde `base`, o con `alReves`, desde cuáles se alcanza `base`. */
function alcance(base: number, alReves: boolean): Uint8Array {
  const cabeza = new Int32Array(red.lon.length).fill(-1);
  const sigue = new Int32Array(red.tramos.length * 2);
  red.tramos.forEach((t, k) => {
    const [x, y] = alReves ? [t.b, t.a] : [t.a, t.b];
    sigue[2 * k] = cabeza[x]!;
    cabeza[x] = 2 * k;
    if (t.unSentido) return;
    sigue[2 * k + 1] = cabeza[y]!;
    cabeza[y] = 2 * k + 1;
  });
  const visto = new Uint8Array(red.lon.length);
  const cola = [base];
  visto[base] = 1;
  for (let x = cola.pop(); x !== undefined; x = cola.pop())
    for (let k = cabeza[x]!; k !== -1; k = sigue[k]!) {
      const t = red.tramos[k >> 1]!;
      const y = t.a === x ? t.b : t.a;
      if (visto[y]) continue;
      visto[y] = 1;
      cola.push(y);
    }
  return visto;
}
const conectados = (base: number) => {
  const [va, viene] = [alcance(base, false), alcance(base, true)];
  return va.map((v, x) => v & viene[x]!);
};
const cercanos = (c: Fila) => {
  const lista: { x: number; m: number }[] = [];
  for (let x = 0; x < red.lon.length; x++)
    if (Math.abs(red.lat[x]! - c[3]) < 0.03 && Math.abs(red.lon[x]! - c[4]) < 0.03)
      lista.push({ x, m: distanciaM(c[3], c[4], red.lat[x]!, red.lon[x]!) });
  return lista
    .filter((p) => p.m <= n.CASETAS_CAMINO_MAX_KM * 1000)
    .sort((a, b) => a.m - b.m)
    .map((p) => p.x);
};
const candidatos = ciudades.map(cercanos);
let unidos = new Uint8Array(0);
// El cruce más céntrico puede ser una calle suelta: se prueba hasta dar con la red grande.
for (const x of candidatos[ciudades.findIndex((c) => c[0] === 'ciudad-de-mexico')]!) {
  unidos = conectados(x);
  if (unidos.reduce((s, v) => s + v, 0) > red.lon.length / 2) break;
}
const cruces = candidatos.map((l, i) => {
  const x = l.find((y) => unidos[y]);
  if (x === undefined) throw new Error(`${ciudades[i]![0]} no quedó en la red.`);
  return x;
});

const contra = o.comparar
  ? (JSON.parse(readFileSync(o.comparar, 'utf8')) as Record<string, { km: number; pesos: number }>)
  : null;
const dibujo = new Dibujo(ciudades.map((c) => enMapa(c[3], c[4])));
const conPagina = new Set(PARES.flatMap(([a, b]) => [`${a}_${b}`, `${b}_${a}`]));
const populares: Record<string, Sentido> = {};
/** Cada camino, ya ligero, para revisar su dibujo. */
const porRevisar: { i: number; j: number; puntos: [number, number][] }[] = [];
/** En unidades del mapa: unos 50 metros, nada junto al tope de la revisión. */
const LIGERO = 0.01;
const detalle: Record<string, (RutaRevisada & { casetas: number[] }) | null> = {};
const tarifasDesde = Number(o.edicion) - n.CASETAS_TARIFA_ANIOS;
const km: (number | null)[][] = [];
const pesos: (number | null)[][] = [];
/** Por renglón, «1» donde alguna caseta de la ruta trae tarifa vieja. */
const viejas: string[] = [];
let [conTierra, iguales, cercaKm, vistas] = [0, 0, 0, 0];
for (const [i, a] of ciudades.entries()) {
  const filaKm: (number | null)[] = [];
  const filaPesos: (number | null)[] = [];
  let filaViejas = '';
  const pide = (b: Fila) => a !== b && porTierra(a, b) && (!contra || `${a[0]}_${b[0]}` in contra);
  const rutas = ciudades.some(pide) ? caminos.desde(cruces[i]!) : null;
  for (const [j, b] of ciudades.entries()) {
    const par = `${a[0]}_${b[0]}`;
    const camino = pide(b) ? rutas!.hasta(cruces[j]!) : null;
    const largo = camino?.reduce((s, t) => s + red.metros.get(t)!, 0) ?? 0;
    const casetas = camino ? casetaDe(camino) : [];
    const cobros = camino ? cobrosDe(casetas, red.tarifas) : null;
    const costo = cobros?.reduce((s, c) => s + c.pesos, 0) ?? null;
    filaKm.push(camino ? Math.round(largo / 1000) : null);
    filaPesos.push(costo === null ? null : Math.round(costo));
    const vieja = casetas.some((c) => (red.anio.get(c.id) ?? Infinity) < tarifasDesde);
    filaViejas += vieja ? '1' : '0';
    if (!pide(b)) continue;
    detalle[par] = camino && {
      km: largo / 1000,
      recta: distanciaM(a[3], a[4], b[3], b[4]) / 1000,
      minutos: camino.reduce((s, t) => s + red.minutos.get(t)!, 0),
      pesos: costo,
      casetas: casetas.map((c) => c.id),
    };
    if (camino && !contra) {
      const paso = crucesDe(cruces[i]!, camino);
      const puntos = paso.map(puntoDe);
      dibujo.agregar(i, j, puntos);
      porRevisar.push({ i, j, puntos: simplificar(puntos, LIGERO) });
      if (conPagina.has(par) && cobros) {
        const cerca = ciudades.flatMap((c, k) => {
          if (k === i || k === j) return [];
          const m = paso.map((x) => distanciaM(c[3], c[4], red.lat[x]!, red.lon[x]!));
          const menor = m.reduce((s, v) => Math.min(s, v), Infinity);
          return menor > n.RUTA_CIUDAD_PASO_KM * 1000 ? [] : [{ slug: c[0], en: m.indexOf(menor) }];
        });
        populares[par] = {
          minutos: Math.round(detalle[par]!.minutos),
          pasa: cerca.sort((x, y) => x.en - y.en).map((c) => c.slug),
          casetas: cobros
            .filter((c) => c.pesos !== 0)
            .map(({ plaza, pesos: cobro }) => {
              const k = camino.findIndex((t) => red.plazas.get(t)?.includes(plaza));
              const [x, y] = puntos[k]!;
              const nombre = nombreCaseta(plaza.id, plaza.nombre);
              const anio = red.anio.get(plaza.id) ?? 0;
              return [nombre, cobro, anio, Math.round(x * 10) / 10, Math.round(y * 10) / 10];
            }),
        };
      }
    }
    const tierra =
      camino?.reduce((s, t) => s + (red.terraceria.has(t) ? red.metros.get(t)! : 0), 0) ?? 0;
    if (tierra > 1000) conTierra++;
    const otra = contra?.[par];
    if (!otra) continue;
    vistas++;
    const mismoKm = Math.abs(largo / 1000 / otra.km - 1) < 0.03;
    const mismoCosto = Math.abs((costo ?? -1) - otra.pesos) < 1;
    if (mismoKm) cercaKm++;
    if (mismoCosto) iguales++;
    if (!mismoCosto)
      console.log(
        `${par}: ${Math.round(largo / 1000)} km $${costo} contra ${Math.round(otra.km)} km $${otra.pesos}`,
        casetas.map((c) => c.nombre).join(', '),
      );
  }
  km.push(filaKm);
  pesos.push(filaPesos);
  viejas.push(filaViejas);
}
let asimetricas = 0;
for (const [par, r] of Object.entries(detalle)) {
  const v = detalle[par.split('_').reverse().join('_')];
  if (r && v && Math.abs((r.pesos ?? 0) - (v.pesos ?? 0)) > n.CASETAS_DIFERENCIA_PESOS)
    asimetricas++;
}
const fallas = fallasDe(detalle, n);
const trazos = dibujo.armar();
if (!contra) {
  // Una unidad del mapa en kilómetros, a la latitud del centro del país.
  const unidad = distanciaM(20, -100, 20, -99) / 1000 / (enMapa(20, -99)[0] - enMapa(20, -100)[0]);
  let peor = 0;
  // En los dos sentidos: que el dibujo no se salte parte del camino ni dé una vuelta que no existe.
  const aparta = (i: number, j: number, puntos: [number, number][]) => {
    const linea = trazoEntre(trazos, i, j);
    return linea
      ? Math.max(separacion(puntos, linea), separacion(linea, puntos)) * unidad
      : Infinity;
  };
  for (const { i, j, puntos } of porRevisar) {
    const par = `${ciudades[i]![0]}_${ciudades[j]![0]}`;
    let lejos = aparta(i, j, puntos);
    if (lejos > n.RUTA_TRAZO_MAX_KM) {
      trazos.exactos[`${i}_${j}`] = dibujo.exacto(i, j);
      lejos = aparta(i, j, puntos);
    }
    peor = Math.max(peor, lejos);
    if (lejos > n.RUTA_TRAZO_MAX_KM)
      fallas.push(`${par}: el dibujo se aparta ${Math.round(lejos)} km`);
  }
  for (const par of conPagina) if (!populares[par]) fallas.push(`${par}: sin detalle`);
  console.log({ revisadas: porRevisar.length, peorKm: peor, exactos: Object.keys(trazos.exactos).length, cruces: trazos.puntos.length / 2, arcos: trazos.arcos.length }); // prettier-ignore
}
// Las parejas asimétricas se cuentan dos veces. Si suben mucho de una edición a otra, hay que mirarlas.
console.log({ conTierra, asimetricas, vistas, iguales, cercaKm, fallas: fallas.length });
if (fallas.length > 0) console.log(fallas.slice(0, 40).join('\n'));
if (o.detalle) writeFileSync(o.detalle, JSON.stringify(detalle));
if (contra) process.exit();
// Todo o nada: una ruta dudosa no se publica.
if (fallas.length > 0) process.exit(1);
writeFileSync('src/lib/casetas/trazos.json', `${JSON.stringify(trazos)}\n`);
writeFileSync('src/lib/casetas/populares.json', `${JSON.stringify(populares, null, 1)}\n`);
writeFileSync(
  'src/lib/casetas/rutas.json',
  `${JSON.stringify({
    descripcion:
      'Kilómetros y casetas en pesos, automóvil, de cada ciudad (fila) a cada ciudad (columna). Lo arma scripts/casetas/generar.ts.',
    fuente: `INEGI, SICT e IMT, Red Nacional de Caminos ${o.edicion}`,
    edicion: Number(o.edicion),
    tarifasDesde,
    ciudades: ciudades.map((c) => c[0]),
    km,
    pesos,
    viejas,
  })}\n`,
);
