// Arma src/lib/marcas/estaciones.json. Se corre a mano; no toca nada remoto.
//
//   node scripts/marcas/generar.ts --sqlite .local/navegacion.db --denue .local/denue/denue.csv \
//     --sitios <carpeta con g500_mx, repsol_mx, valero_mx, bp y shell .geojson>
//
// La base sale de `pnpm ingesta --descargar --sqlite .local/navegacion.db`. El archivo del DENUE es
// el masivo del INEGI (ver scripts/directorio/extraer.ts): trae nombres de personas, vive solo en
// .local/ y de él aquí solo sale la marca. Los .geojson son de All the Places (CC0), que lee el
// buscador de estaciones de cada marca: https://alltheplaces.xyz
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { identificar, marcaDelNombre, type ConMarca } from './identificar.ts';

const { values: o } = parseArgs({
  options: { sqlite: { type: 'string' }, denue: { type: 'string' }, sitios: { type: 'string' } },
  args: process.argv.slice(2).filter((a) => a !== '--'),
});
if (!o.sqlite || !o.denue || !o.sitios) throw new Error('Faltan --sqlite, --denue o --sitios.');

const n = JSON.parse(readFileSync('config/parametros.json', 'utf8')) as Record<string, number>;
const { edicion } = JSON.parse(readFileSync('config/directorio.json', 'utf8')) as {
  edicion: string;
};
const enMexico = (p: { lat: number; lon: number }) =>
  p.lat >= n.MEXICO_LAT_MIN! &&
  p.lat <= n.MEXICO_LAT_MAX! &&
  p.lon >= n.MEXICO_LON_MIN! &&
  p.lon <= n.MEXICO_LON_MAX!;

const db = new DatabaseSync(o.sqlite, { readOnly: true });
const estaciones = (
  db
    .prepare(
      `SELECT lower(replace(permiso, '/', '-')) AS id, lat, lon FROM estaciones WHERE baja IS NULL
       AND lat IS NOT NULL AND instr(',' || banderas || ',', ',SIN_UBICACION,') = 0`,
    )
    .all() as unknown as { id: string; lat: number; lon: number }[]
).filter(enMexico);

// Solo la marca de la gasolinera: el archivo trae también sus tiendas y cafeterías.
const SITIOS = {
  g500_mx: 'G500',
  repsol_mx: 'Repsol',
  valero_mx: 'Valero',
  bp: 'BP',
  shell: 'Shell',
};
interface Capa {
  dataset_attributes: { 'spider:collection_time': string };
  features: {
    geometry: { coordinates: [number, number] } | null;
    properties: Record<string, string>;
  }[];
}
const fechas: Record<string, string> = {};
const sitios = Object.entries(SITIOS).flatMap(([archivo, marca]) => {
  const capa = JSON.parse(readFileSync(join(o.sitios!, `${archivo}.geojson`), 'utf8')) as Capa;
  const id = marca.toLowerCase();
  fechas[id] = capa.dataset_attributes['spider:collection_time'].slice(0, 10);
  return capa.features
    .filter(
      (f) => f.geometry && f.properties['addr:country'] === 'MX' && f.properties.brand === marca,
    )
    .map((f) => ({ marca: id, lon: f.geometry!.coordinates[0], lat: f.geometry!.coordinates[1] }))
    .filter(enMexico);
});

const columnas = (l: string) =>
  [...l.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => m[1] ?? m[2] ?? '');
const denue: ConMarca[] = [];
let encabezado: string[] | null = null;
for await (const l of createInterface({
  input: createReadStream(o.denue, { encoding: 'latin1' }),
  crlfDelay: Infinity,
})) {
  if (encabezado && !l.includes('"468411"')) continue;
  const c = columnas(l);
  if (!encabezado) {
    encabezado = c;
    continue;
  }
  const v = (k: string) => c[encabezado!.indexOf(k)] ?? '';
  if (c.length !== encabezado.length) throw new Error('Un renglón del DENUE no cuadra.');
  if (v('codigo_act') !== '468411') continue;
  denue.push({
    marca: marcaDelNombre(v('nom_estab')),
    lat: Number(v('latitud')),
    lon: Number(v('longitud')),
  });
}

const marcas = identificar(estaciones, sitios, denue, n.TOLERANCIA_DIRECCION_M!);
const por = Object.groupBy(Object.entries(marcas), ([, m]) => m);
const salida = Object.fromEntries(
  Object.keys(por)
    .sort()
    .map((m) => [m, por[m]!.map(([id]) => id).sort()]),
);
writeFileSync(
  'src/lib/marcas/estaciones.json',
  `${JSON.stringify(
    {
      descripcion:
        'Permisos de las estaciones identificadas con cada marca, por cercanía. Lo arma scripts/marcas/generar.ts.',
      fuentes:
        'Buscadores de estaciones de las marcas, por All the Places (CC0), y nombre comercial en INEGI, DENUE. La asociación es de gasofacil.',
      edicion_denue: edicion,
      fechas_sitios: fechas,
      tolerancia_m: n.TOLERANCIA_DIRECCION_M,
      marcas: salida,
    },
    null,
    2,
  )}\n`,
);
console.log({
  estaciones: estaciones.length,
  sitios: sitios.length,
  denue: denue.length,
  conMarca: Object.keys(marcas).length,
  ...Object.fromEntries(Object.entries(salida).map(([m, l]) => [m, l.length])),
});
