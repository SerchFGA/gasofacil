// Arma src/lib/navegacion/puntos.json. Se corre a mano; no toca nada remoto.
//
//   node scripts/navegacion/generar.ts --sqlite .local/navegacion.db \
//     --extracto .local/denue/denue-468411.csv.gz --osm <respuesta de Overpass>.json
//
// La base sale de `pnpm ingesta --descargar --sqlite .local/navegacion.db`, con el dato del día: la
// llave es el punto exacto de la CNE.
// La respuesta de Overpass sale de esta consulta (https://overpass-api.de/api/interpreter):
//   [out:json][timeout:90];area["ISO3166-1"="MX"][admin_level=2]->.m;
//   nwr["amenity"="fuel"](area.m);out center tags;
// El resultado es una base derivada de OpenStreetMap: se publica en el repositorio con su licencia.
import { readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { cargarExtracto, leerConfigDirectorio } from '../directorio/extracto.ts';
import { elegirPuntos, leerOsm, type Punto, type UmbralesNavegacion } from './elegir.ts';

const { values: o } = parseArgs({
  options: {
    sqlite: { type: 'string' },
    extracto: { type: 'string' },
    osm: { type: 'string' },
  },
  args: process.argv.slice(2).filter((a) => a !== '--'),
});
if (!o.sqlite || !o.extracto || !o.osm) throw new Error('Faltan --sqlite, --extracto u --osm.');

const n = JSON.parse(readFileSync('config/parametros.json', 'utf8')) as UmbralesNavegacion &
  Record<`MEXICO_${'LAT' | 'LON'}_${'MIN' | 'MAX'}`, number>;
const db = new DatabaseSync(o.sqlite, { readOnly: true });
// Solo coordenadas de las activas con un punto que sirve.
const cne = db
  .prepare(
    `SELECT lat, lon FROM estaciones WHERE baja IS NULL AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?
     AND instr(',' || banderas || ',', ',SIN_UBICACION,') = 0`,
  )
  .all(
    n.MEXICO_LAT_MIN,
    n.MEXICO_LAT_MAX,
    n.MEXICO_LON_MIN,
    n.MEXICO_LON_MAX,
  ) as unknown as Punto[];
const extracto = o.extracto;
const denue = await cargarExtracto(
  leerConfigDirectorio(readFileSync('config/directorio.json', 'utf8')),
  async () => readFileSync(extracto),
);
const crudo = JSON.parse(readFileSync(o.osm, 'utf8')) as Parameters<typeof leerOsm>[0] & {
  osm3s: { timestamp_osm_base: string };
  remark?: string;
};
// Overpass responde 200 con un `remark` cuando se le acaba el tiempo: el resultado viene cortado.
if (crudo.remark) throw new Error(`Overpass no terminó: ${crudo.remark}`);
const osm = leerOsm(crudo, n);
const elegidos = elegirPuntos({ cne, osm, denue }, n);

// Cinco decimales son alrededor de un metro.
const par = (p: Punto, d?: number) =>
  d === undefined ? `${p.lat},${p.lon}` : `${Number(p.lat.toFixed(d))},${Number(p.lon.toFixed(d))}`;
const puntos = Object.fromEntries(
  elegidos.map((x) => [par(x.cne), par(x.osm, 5)] as const).sort(([a], [b]) => (a < b ? -1 : 1)),
);
writeFileSync(
  'src/lib/navegacion/puntos.json',
  `${JSON.stringify(
    {
      descripcion:
        'Punto de la CNE y el de OpenStreetMap que lo reemplaza en los enlaces para llegar. Lo arma scripts/navegacion/generar.ts.',
      licencia:
        'Los puntos de reemplazo: © colaboradores de OpenStreetMap, Open Database License (ODbL) 1.0: https://www.openstreetmap.org/copyright. Las llaves son los puntos que publica la CNE.',
      fecha_osm: crudo.osm3s.timestamp_osm_base.slice(0, 10),
      parametros: Object.fromEntries(
        Object.entries(n).filter(([k]) => k.startsWith('NAVEGACION_')),
      ),
      puntos,
    },
    null,
    2,
  )}\n`,
);
console.log({ cne: cne.length, osm: osm.length, denue: denue.length, elegidos: elegidos.length });
