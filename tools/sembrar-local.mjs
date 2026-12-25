// Siembra la D1 LOCAL con las migraciones y la semilla inventada de e2e y Lighthouse (T-013).
//
//   pnpm sembrar
//
// Nunca toca la D1 remota: `cf d1 migrations apply` va a la base remota si le falta `--local`
// (la máquina de Sergio está autenticada), así que `--local` va fijo aquí, no como opción, y
// tests/unidad/sembrar-local.test.ts lo revisa. Además se niega a correr con un token de
// Cloudflare en el entorno, para no correr nunca en el job de producción.
//
// `cf d1 migrations apply --local` falla con SQLITE_READONLY si se corre dos veces sobre la misma
// base local (Windows, 2026-12-24): se borran solo la base local de D1 (.cloudflare/state/v3/d1)
// y la carpeta de trabajo (.cloudflare/semilla), y se aplica todo en una corrida: las migraciones
// del repo más la semilla como 9000_semilla.sql.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Lo único que se borra: la base local de D1 y la carpeta de trabajo de la siembra. */
export const CARPETAS_BORRADAS = [
  join('.cloudflare', 'state', 'v3', 'd1'),
  join('.cloudflare', 'semilla'),
];

/** Argumentos de `cf`: `--local` fijo. */
export function argumentosAplicar(id, carpeta) {
  return ['d1', 'migrations', 'apply', id, '--local', '--dir', carpeta];
}

/** Motivo para no correr, o null. */
export function motivoParaNegarse(entorno) {
  if (entorno.CLOUDFLARE_API_TOKEN || entorno.CLOUDFLARE_D1_TOKEN)
    return 'Hay un token de Cloudflare en el entorno: la siembra local no corre aquí.';
  return null;
}

/** El id de la D1 del binding `DB` (el preview lee la base local con ese id). */
export function idDeLaBase(config) {
  const id = config.match(/d1\(\{\s*id:\s*'([0-9a-f-]{36})'/)?.[1];
  if (!id) throw new Error('No encontré el id de la D1 en cloudflare.config.ts');
  return id;
}

function sembrar(raiz) {
  const motivo = motivoParaNegarse(process.env);
  if (motivo) throw new Error(motivo);
  const id = idDeLaBase(readFileSync(join(raiz, 'cloudflare.config.ts'), 'utf8'));
  for (const c of CARPETAS_BORRADAS) rmSync(join(raiz, c), { recursive: true, force: true });
  const carpeta = join(raiz, '.cloudflare', 'semilla');
  mkdirSync(carpeta, { recursive: true });
  for (const f of readdirSync(join(raiz, 'migrations')).filter((n) => n.endsWith('.sql')))
    copyFileSync(join(raiz, 'migrations', f), join(carpeta, f));
  copyFileSync(
    join(raiz, 'tests', 'fixtures', 'sitio', 'semilla.sql'),
    join(carpeta, '9000_semilla.sql'),
  );
  const cf = join(raiz, 'node_modules', 'cf', 'bin', 'cf');
  const salida = execFileSync(process.execPath, [cf, ...argumentosAplicar(id, carpeta)], {
    cwd: raiz,
    encoding: 'utf8',
  });
  if (!salida.includes('9000_semilla.sql')) {
    console.error(salida);
    throw new Error('La semilla no se aplicó');
  }
  console.log('D1 local sembrada');
}

// Solo al correrlo como comando: la prueba importa las funciones sin sembrar.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) sembrar(process.cwd());
