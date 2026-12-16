// Guarda de carriles de gasofacil.mx.
//
// Calcula si un diff es de carril verde (lo puede fusionar el agente) o rojo (lo fusiona el
// usuario). Las reglas (carriles.json) y este mismo script se leen DESDE LA RAMA BASE en la
// integración continua, para que un PR no pueda ensanchar su propio carril.
//
//   node scripts/guarda-carril.mjs --base origin/main [--head pr]   # imprime carril=verde|rojo
//
// Sale con código 0 si el carril es verde y 1 si es rojo. Con --solo-informar sale siempre 0.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { argv, env, exit, platform } from 'node:process';
import { fileURLToPath } from 'node:url';

/** Convierte un glob simple (`**` cruza carpetas, `*` no) en una expresión regular. */
function aRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      re += '.*';
      i++;
      if (glob[i + 1] === '/') i++;
    } else if (c === '*') {
      re += '[^/]*';
    } else {
      re += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  // Sin distinguir mayúsculas: en Windows y macOS `Migrations/` y `migrations/` son lo mismo.
  return new RegExp(`^${re}$`, 'i');
}

/** ¿La ruta coincide con el glob? */
export function coincide(ruta, glob) {
  return aRegex(glob).test(ruta);
}

const algunGlob = (ruta, globs = []) => globs.some((g) => coincide(ruta, g));

/**
 * Carril de un diff. `cambios` = [{ estado: 'M'|'A'|'D'|'R087'..., rutas: [ruta, ...] }].
 * Verde solo si hay cambios, la configuración es legible, ninguna ruta es siempre roja, y
 * cada ruta es verde (o verde solo para altas y el cambio es un alta).
 */
export function carrilDe(cambios, config) {
  if (!config || !Array.isArray(config.verde) || cambios.length === 0) return 'rojo';
  for (const { estado, rutas } of cambios) {
    if (!Array.isArray(rutas) || rutas.length === 0) return 'rojo';
    for (const ruta of rutas) {
      if (algunGlob(ruta, config.siempreRojo)) return 'rojo';
      const verde = algunGlob(ruta, config.verde);
      const altaVerde = estado === 'A' && algunGlob(ruta, config.verdeSoloAltas);
      if (!verde && !altaVerde) return 'rojo';
    }
  }
  return 'verde';
}

/**
 * Lee la salida de `git diff --name-status`. Con `-z` (lo que usa la guarda) los campos van
 * separados por NUL y las rutas no ASCII llegan tal cual; renombres y copias traen dos rutas.
 * Sin `-z` se aceptan líneas con tabuladores (uso manual). Una ruta citada por git (empieza
 * con comillas) se rechaza: no se puede comparar contra los globs y no debe pasar como verde.
 */
export function parsearNameStatus(texto) {
  const cambios = [];
  if (texto.includes('\0')) {
    const campos = texto.split('\0').filter((c) => c !== '');
    for (let i = 0; i < campos.length;) {
      const estado = campos[i++];
      const n = /^[RC]/.test(estado) ? 2 : 1;
      const rutas = campos.slice(i, i + n);
      if (rutas.length !== n) throw new Error(`Entrada incompleta en el diff: ${estado}`);
      cambios.push({ estado, rutas });
      i += n;
    }
  } else {
    for (const linea of texto
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)) {
      const [estado, ...rutas] = linea.split('\t');
      cambios.push({ estado, rutas });
    }
  }
  for (const { rutas } of cambios) {
    if (rutas.some((r) => r.startsWith('"'))) {
      throw new Error(`Ruta citada en el diff: ${JSON.stringify(rutas)}`);
    }
  }
  return cambios;
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function principal() {
  const i = argv.indexOf('--base');
  const base = i > -1 ? argv[i + 1] : 'origin/main';
  const h = argv.indexOf('--head');
  const head = h > -1 ? argv[h + 1] : 'HEAD';
  const soloInformar = argv.includes('--solo-informar');
  let config = null;
  try {
    config = JSON.parse(git(['show', `${base}:carriles.json`]));
  } catch {
    console.error(`No pude leer carriles.json desde ${base}: el carril es rojo.`);
  }
  let cambios = [];
  try {
    cambios = parsearNameStatus(
      git(['-c', 'core.quotePath=false', 'diff', '--name-status', '-z', `${base}...${head}`]),
    );
  } catch {
    console.error(`No pude calcular el diff contra ${base}: el carril es rojo.`);
  }
  const carril = carrilDe(cambios, config);
  console.log(`carril=${carril}`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `carril=${carril}\n`);
  exit(soloInformar || carril === 'verde' ? 0 : 1);
}

const normal = (r) => (platform === 'win32' ? r.toLowerCase() : r);
if (argv[1] && normal(resolve(argv[1])) === normal(fileURLToPath(import.meta.url))) principal();
