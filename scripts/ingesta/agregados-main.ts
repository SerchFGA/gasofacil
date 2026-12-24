// Agregados diarios y versión de los datos desde la línea de comandos (T-013 bloque 2). Último
// paso de la ingesta diaria, después de la geografía y el directorio.
//
//   pnpm agregados --sqlite .local/ingesta.db
//   pnpm agregados --d1 --resumen resumen.json --resumen geografia.json [--hubo-falla] [--revisar-purga]
//
// --d1 escribe en producción (zona delicada): solo lo corre el workflow ingesta.yml, con
// CLOUDFLARE_D1_TOKEN, CLOUDFLARE_ACCOUNT_ID y D1_BASE_ID en el entorno. Cada --resumen es el JSON
// de un paso previo; uno que no se puede leer cuenta como «escribió» y mueve la versión. Solo
// imprime conteos: nunca SQL ni parámetros (el registro de Actions es público).
import { readFileSync } from 'node:fs';
import { argv, env, exit } from 'node:process';
import { baseSqlite, type BaseGeo } from '../geografia/asignar.ts';
import { correrAgregados, umbralesAgregadosDe, type ResumenPaso } from './agregados.ts';
import { clienteD1 } from './db-d1.ts';
import { abrirSqlite, aplicarMigraciones } from './db-sqlite.ts';
import { leerParametros } from './parametros.ts';

function requerida(nombre: string): string {
  const v = env[nombre];
  if (!v) throw new Error(`Falta la variable de entorno ${nombre}.`);
  return v;
}

export function leerOpciones(args: readonly string[]) {
  const o = {
    sqlite: undefined as string | undefined,
    d1: false,
    resumenes: [] as string[],
    huboFalla: false,
    revisarPurga: false,
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--') continue;
    else if (a === '--d1') o.d1 = true;
    else if (a === '--hubo-falla') o.huboFalla = true;
    else if (a === '--revisar-purga') o.revisarPurga = true;
    else if (a === '--sqlite' || a === '--resumen') {
      const v = args[i + 1];
      if (v === undefined || v.startsWith('--')) throw new Error(`Falta el valor de ${a}.`);
      if (a === '--sqlite') o.sqlite = v;
      else o.resumenes.push(v);
      i++;
    } else throw new Error(`Opción desconocida: ${a}`);
  }
  if (o.d1 === (o.sqlite !== undefined))
    throw new Error('Elige un destino: --sqlite <ruta> o --d1.');
  return o;
}

/** El resumen de un paso; null si el archivo falta o no es JSON (cuenta como «escribió»). */
export function leerResumen(ruta: string): ResumenPaso {
  try {
    const r = JSON.parse(readFileSync(ruta, 'utf8')) as unknown;
    return r && typeof r === 'object' ? (r as ResumenPaso) : null;
  } catch {
    return null;
  }
}

async function principal() {
  const o = leerOpciones(argv.slice(2));
  const umbrales = umbralesAgregadosDe(
    leerParametros(readFileSync('config/parametros.json', 'utf8')),
  );
  let base: BaseGeo;
  if (o.d1) {
    base = clienteD1({
      cuenta: requerida('CLOUDFLARE_ACCOUNT_ID'),
      base: requerida('D1_BASE_ID'),
      token: requerida('CLOUDFLARE_D1_TOKEN'),
    });
  } else {
    const db = abrirSqlite(o.sqlite!);
    db.exec('PRAGMA foreign_keys = ON'); // como D1
    aplicarMigraciones(db, 'migrations');
    base = baseSqlite(db);
  }
  const resumen = await correrAgregados({
    base,
    umbrales,
    ahora: new Date(),
    resumenes: o.resumenes.map(leerResumen),
    huboFalla: o.huboFalla,
    revisarPurga: o.revisarPurga,
  });
  console.log(JSON.stringify(resumen, null, 2));
  exit(resumen.motivos.length > 0 ? 1 : 0);
}

// Solo al correrlo como comando: las pruebas importan leerOpciones y leerResumen.
if (import.meta.main) {
  principal().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    exit(1);
  });
}
