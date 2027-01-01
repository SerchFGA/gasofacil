// Arma src/lib/casetas/rutas.json: kilómetros y casetas entre ciudades. Se corre a mano, una vez por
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
import { EXCLUIDAS, INVERTIDOS } from './correcciones.ts';
import { porQueNo, sentidoRoto, type LimitesRuta } from './freno.ts';
import { Caminos } from './grafo.ts';
import { sumarPeaje } from './peaje.ts';
import { leerRed, type PesosRuta } from './red.ts';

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
  Record<'CASETAS_CAMINO_MAX_KM' | 'CASETAS_TARIFA_ANIOS', number>;

type Fila = [slug: string, nombre: string, ent: string, lat: number, lon: number];
const ciudades = JSON.parse(readFileSync('src/lib/casetas/ciudades.json', 'utf8')) as Fila[];
const aislada = (x: string, y: string) => x === '03' && y !== '02' && y !== '03';
const porTierra = (a: Fila, b: Fila) => !aislada(a[2], b[2]) && !aislada(b[2], a[2]);

const red = leerRed(o.red, n, { excluidas: EXCLUIDAS, invertidos: INVERTIDOS }, 1);
const caminos = new Caminos(red.lon.length, red.tramos, red.maniobras);
const casetaDe = (camino: number[]) => camino.flatMap((t) => red.plazas.get(t) ?? []);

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
const fallas: string[] = [];
const detalle: Record<
  string,
  { km: number; minutos: number; pesos: number | null; casetas: number[] }
> = {};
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
    const costo = camino ? sumarPeaje(casetas, red.tarifas) : null;
    filaKm.push(camino ? Math.round(largo / 1000) : null);
    filaPesos.push(costo === null ? null : Math.round(costo));
    const vieja = casetas.some(
      (c) => (red.anio.get(c.id) ?? Infinity) < Number(o.edicion) - n.CASETAS_TARIFA_ANIOS,
    );
    filaViejas += vieja ? '1' : '0';
    if (!pide(b)) continue;
    detalle[par] = {
      km: largo / 1000,
      minutos: camino?.reduce((s, t) => s + red.minutos.get(t)!, 0) ?? 0,
      pesos: costo,
      casetas: casetas.map((c) => c.id),
    };
    const ruta = camino && {
      km: largo / 1000,
      recta: distanciaM(a[3], a[4], b[3], b[4]) / 1000,
      pesos: costo,
    };
    const motivo = porQueNo(ruta, n);
    if (motivo) fallas.push(`${par}: ${motivo} (${casetas.map((c) => c.id).join()})`);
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
  if (!v) continue;
  if (sentidoRoto(r.minutos, v.minutos, n))
    fallas.push(`${par}: ${Math.round(r.minutos)} min y ${Math.round(v.minutos)} de regreso`);
  if (Math.abs((r.pesos ?? 0) - (v.pesos ?? 0)) > 50) asimetricas++;
}
// Las parejas asimétricas se cuentan dos veces. Si suben mucho de una edición a otra, hay que mirarlas.
console.log({ conTierra, asimetricas, vistas, iguales, cercaKm, fallas: fallas.length });
if (fallas.length > 0) console.log(fallas.slice(0, 40).join('\n'));
if (o.detalle) writeFileSync(o.detalle, JSON.stringify(detalle));
if (contra) process.exit();
// Todo o nada: una ruta dudosa no se publica.
if (fallas.length > 0) process.exit(1);
writeFileSync(
  'src/lib/casetas/rutas.json',
  `${JSON.stringify({
    descripcion:
      'Kilómetros y casetas en pesos, automóvil, de cada ciudad (fila) a cada ciudad (columna). Lo arma scripts/casetas/generar.ts.',
    fuente: `INEGI, SICT e IMT, Red Nacional de Caminos ${o.edicion}`,
    edicion: Number(o.edicion),
    ciudades: ciudades.map((c) => c[0]),
    km,
    pesos,
    viejas,
  })}\n`,
);
