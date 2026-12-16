// Freno de commit: revisa lo que va en staging. Lo llama .githooks/pre-commit.
// Falla si se intenta versionar un archivo de secretos, si un archivo trae algo con forma
// de llave o token, o si aparece una raya en la redacción. El repositorio es público.
import { execFileSync } from 'node:child_process';
import { exit } from 'node:process';
import { esArchivoDeSecretos, lineaConSecreto } from './secretos.mjs';

const RAYA = String.fromCharCode(0x2014); // la raya, escrita así para no contenerla
const SIN_REVISAR_TEXTO = [/^pnpm-lock\.yaml$/, /\.(png|jpe?g|webp|ico|gif|woff2?|pmtiles|gz)$/i];

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
// -z y core.quotePath=false: las rutas no ASCII llegan tal cual y no escapan a los patrones.
const archivos = git([
  '-c',
  'core.quotePath=false',
  'diff',
  '--cached',
  '--name-only',
  '--diff-filter=ACMR',
  '-z',
])
  .split('\0')
  .filter(Boolean);

const errores = [];
for (const ruta of archivos) {
  if (esArchivoDeSecretos(ruta)) {
    errores.push(`${ruta}: es un archivo de secretos; no se versiona.`);
    continue;
  }
  if (SIN_REVISAR_TEXTO.some((r) => r.test(ruta))) continue;
  let texto = '';
  try {
    texto = git(['show', `:${ruta}`]);
  } catch {
    errores.push(`${ruta}: no pude leerlo de staging; el commit se detiene por seguridad.`);
    continue;
  }
  texto.split('\n').forEach((linea, i) => {
    const secreto = lineaConSecreto(linea);
    if (secreto) errores.push(`${ruta}:${i + 1}: parece ${secreto}.`);
    if (linea.includes(RAYA))
      errores.push(`${ruta}:${i + 1}: tiene una raya; usa coma, dos puntos o paréntesis.`);
  });
}

if (errores.length) {
  console.error('El commit se detuvo:\n- ' + errores.slice(0, 30).join('\n- '));
  exit(1);
}
