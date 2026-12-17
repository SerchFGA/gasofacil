// Dirección de las estaciones desde la línea de comandos (T-008 PR B). Corre después de la geografía.
//
//   pnpm directorio --sqlite .local/ingesta.db --extracto .local/denue/denue-468411.csv.gz
//   pnpm directorio --d1      # el extracto se baja de R2 solo si hay estaciones pendientes
//
// --d1 escribe en producción (zona delicada): solo lo corre el workflow ingesta.yml, con
// CLOUDFLARE_D1_TOKEN, CLOUDFLARE_R2_TOKEN, CLOUDFLARE_ACCOUNT_ID y D1_BASE_ID en el entorno.
// Solo imprime conteos: nunca SQL, parámetros, direcciones ni razones sociales (el registro de
// Actions es público). Fuente: INEGI, DENUE.
import { readFileSync } from 'node:fs';
import { argv, env, exit } from 'node:process';
import { baseSqlite, type BaseGeo } from '../geografia/asignar.ts';
import { desdeR2, type Obtener } from '../geografia/capa.ts';
import { clienteD1 } from '../ingesta/db-d1.ts';
import { abrirSqlite, aplicarMigraciones } from '../ingesta/db-sqlite.ts';
import { leerParametros } from '../ingesta/parametros.ts';
import { correrDirectorio, umbralesDirectorioDe } from './asignar.ts';
import { cargarExtracto, leerConfigDirectorio } from './extracto.ts';

function requerida(nombre: string): string {
  const v = env[nombre];
  if (!v) throw new Error(`Falta la variable de entorno ${nombre}.`);
  return v;
}

function leerOpciones(args: readonly string[]) {
  const o: { sqlite?: string; extracto?: string; d1: boolean } = { d1: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--') continue;
    if (a === '--d1') o.d1 = true;
    else if (a === '--sqlite' || a === '--extracto') {
      const v = args[i + 1];
      if (v === undefined || v.startsWith('--')) throw new Error(`Falta el valor de ${a}.`);
      o[a === '--sqlite' ? 'sqlite' : 'extracto'] = v;
      i++;
    } else throw new Error(`Opción desconocida: ${a}`);
  }
  if (o.d1 === (o.sqlite !== undefined))
    throw new Error('Elige un destino: --sqlite <ruta> (con --extracto <archivo>) o --d1.');
  if (o.sqlite !== undefined && o.extracto === undefined)
    throw new Error('Con --sqlite hace falta --extracto <archivo>.');
  if (o.d1 && o.extracto !== undefined)
    throw new Error('Con --d1 el extracto sale de R2 y se verifica su huella: no uses --extracto.');
  return o;
}

async function principal() {
  const o = leerOpciones(argv.slice(2));
  const config = leerConfigDirectorio(readFileSync('config/directorio.json', 'utf8'));
  const umbrales = umbralesDirectorioDe(
    leerParametros(readFileSync('config/parametros.json', 'utf8')),
  );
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
    // El archivo local, comprimido o no; su huella se verifica igual que la de R2.
    const ruta = o.extracto!;
    obtener = async () => readFileSync(ruta);
  }
  const resumen = await correrDirectorio({
    base,
    config,
    cargarExtracto: () => cargarExtracto(config, obtener),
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
