// Municipio de las estaciones desde la línea de comandos (T-008). Corre después de la ingesta.
//
//   pnpm geografia --sqlite .local/ingesta.db --capa <carpeta con 00mun.shp, .dbf, .prj y .cpg>
//   pnpm geografia --d1      # la capa se baja de R2 solo si hay estaciones pendientes
//
// --d1 escribe en producción (zona delicada): solo lo corre el workflow ingesta.yml, con
// CLOUDFLARE_D1_TOKEN, CLOUDFLARE_R2_TOKEN, CLOUDFLARE_ACCOUNT_ID y D1_BASE_ID en el entorno.
// Solo imprime conteos: nunca SQL, parámetros ni razones sociales (el registro de Actions es público).
// Fuente de la capa: INEGI, Marco Geoestadístico Integrado.
import { readFileSync } from 'node:fs';
import { argv, env, exit } from 'node:process';
import { clienteD1 } from '../ingesta/db-d1.ts';
import { abrirSqlite, aplicarMigraciones } from '../ingesta/db-sqlite.ts';
import { leerParametros } from '../ingesta/parametros.ts';
import { baseSqlite, correrGeografia, umbralesGeoDe, type BaseGeo } from './asignar.ts';
import { cargarCapa, desdeCarpeta, desdeR2, leerConfigGeo, type Obtener } from './capa.ts';

function requerida(nombre: string): string {
  const v = env[nombre];
  if (!v) throw new Error(`Falta la variable de entorno ${nombre}.`);
  return v;
}

function leerOpciones(args: readonly string[]) {
  const o: { sqlite?: string; capa?: string; d1: boolean } = { d1: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--') continue;
    if (a === '--d1') o.d1 = true;
    else if (a === '--sqlite' || a === '--capa') {
      const v = args[i + 1];
      if (v === undefined || v.startsWith('--')) throw new Error(`Falta el valor de ${a}.`);
      o[a === '--sqlite' ? 'sqlite' : 'capa'] = v;
      i++;
    } else throw new Error(`Opción desconocida: ${a}`);
  }
  if (o.d1 === (o.sqlite !== undefined))
    throw new Error('Elige un destino: --sqlite <ruta> (con --capa <carpeta>) o --d1.');
  if (o.sqlite !== undefined && o.capa === undefined)
    throw new Error('Con --sqlite hace falta --capa <carpeta>.');
  if (o.d1 && o.capa !== undefined)
    throw new Error('Con --d1 la capa sale de R2 y se verifica su huella: no uses --capa.');
  return o;
}

async function principal() {
  const o = leerOpciones(argv.slice(2));
  const config = leerConfigGeo(readFileSync('config/geografia.json', 'utf8'));
  const umbrales = umbralesGeoDe(leerParametros(readFileSync('config/parametros.json', 'utf8')));
  let base: BaseGeo;
  let obtener: Obtener;
  if (o.d1) {
    const cuenta = requerida('CLOUDFLARE_ACCOUNT_ID');
    base = clienteD1({
      cuenta,
      base: requerida('D1_BASE_ID'),
      token: requerida('CLOUDFLARE_D1_TOKEN'),
    });
    obtener = desdeR2({ cuenta, token: requerida('CLOUDFLARE_R2_TOKEN'), bucket: config.bucket });
  } else {
    const db = abrirSqlite(o.sqlite!);
    db.exec('PRAGMA foreign_keys = ON'); // como D1
    aplicarMigraciones(db, 'migrations');
    base = baseSqlite(db);
    obtener = desdeCarpeta(o.capa!);
  }
  const resumen = await correrGeografia({
    base,
    config,
    cargarCapa: () => cargarCapa(config, obtener),
    umbrales,
    ahora: new Date(),
  });
  console.log(JSON.stringify(resumen, null, 2));
  exit(resumen.estado === 'abortada' ? 1 : 0);
}

principal().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  exit(1);
});
