// Mide cuántas estaciones de un `places` quedan en un municipio del Marco Geoestadístico. Solo
// imprime conteos: nunca razones sociales. Corre en local, sin tocar D1:
//   node scripts/geografia/medir.ts <places.xml> <carpeta con 00mun.shp, .dbf, .prj y .cpg> [tolerancia m]
// Sin tolerancia usa TOLERANCIA_MUNICIPIO_M de config/parametros.json.
// Fuente de la capa: INEGI, Marco Geoestadístico Integrado 2025 (mg_2025_integrado.zip).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { leerParametros, numero } from '../ingesta/parametros.ts';
import { parsearUbicaciones } from '../ingesta/parsear.ts';
import { leerPrj, proyectarLcc } from './lcc.ts';
import { crearIndice, ubicar } from './municipios.ts';
import { codificacionDeCpg, leerDbf, leerShp } from './shp.ts';

const [places, capa, tol] = process.argv.slice(2);
if (!places || !capa) {
  console.error(
    'Uso: node scripts/geografia/medir.ts <places.xml> <carpeta de la capa> [tolerancia]',
  );
  process.exit(2);
}
const tolerancia =
  tol !== undefined
    ? Number(tol)
    : numero(
        leerParametros(readFileSync('config/parametros.json', 'utf8')),
        'TOLERANCIA_MUNICIPIO_M',
      );
const indice = crearIndice(
  leerShp(readFileSync(join(capa, '00mun.shp'))),
  leerDbf(
    readFileSync(join(capa, '00mun.dbf')),
    codificacionDeCpg(readFileSync(join(capa, '00mun.cpg'), 'utf8')),
  ),
);
const prj = leerPrj(readFileSync(join(capa, '00mun.prj'), 'utf8'));

const conteo = {
  estaciones: 0,
  sinCoordenadas: 0,
  enCero: 0,
  usables: 0,
  dentro: 0,
  cerca: 0,
  sinMunicipio: 0,
};
const municipios = new Set<string>();
for (const u of parsearUbicaciones(readFileSync(places, 'utf8'))) {
  conteo.estaciones++;
  if (u.lon === null || u.lat === null) conteo.sinCoordenadas++;
  else if (u.lon === 0 && u.lat === 0) conteo.enCero++;
  else {
    conteo.usables++;
    const [x, y] = proyectarLcc(u.lon, u.lat, prj);
    const r = ubicar(indice, x, y, tolerancia);
    if (!r) conteo.sinMunicipio++;
    else {
      municipios.add(r.cvegeo);
      if (r.distancia === 0) conteo.dentro++;
      else conteo.cerca++;
    }
  }
}
const asignadas = conteo.dentro + conteo.cerca;
console.log(
  JSON.stringify(
    {
      ...conteo,
      tolerancia,
      municipiosConEstacion: municipios.size,
      porcentajeDeUsables: Number(((100 * asignadas) / conteo.usables).toFixed(2)),
    },
    null,
    1,
  ),
);
