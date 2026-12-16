// Revisión del build (último paso de `pnpm check`). Falla si el build no existe, si una
// página HTML no trae lang="es-MX", <title> y canonical, si aparece una raya en el HTML, o
// si se coló al build un archivo que no debe publicarse.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { exit } from 'node:process';

const RAYA = '\u2014';
// Con @astrojs/cloudflare 15 el build sale en .cloudflare/output (ADR-01); dist/ queda de respaldo.
const DIST = ['.cloudflare/output/v1/workers/default/assets', 'dist'].find((d) => existsSync(d));
const PROHIBIDOS = [/\.env/, /\.dev\.vars/, /\.pem$/, /\.map$/];

function recorrer(dir) {
  return readdirSync(dir).flatMap((n) => {
    const r = join(dir, n);
    return statSync(r).isDirectory() ? recorrer(r) : [r];
  });
}

if (!DIST) {
  console.error('No encontré el build (.cloudflare/output ni dist/): corre pnpm build.');
  exit(1);
}
const archivos = recorrer(DIST);
const errores = [];
for (const a of archivos) {
  const rel = relative(DIST, a).split(sep).join('/');
  if (PROHIBIDOS.some((p) => p.test(rel))) errores.push(`${rel}: no debe publicarse.`);
  if (!rel.endsWith('.html')) continue;
  const html = readFileSync(a, 'utf8');
  if (!/<html[^>]*lang="es-MX"/.test(html)) errores.push(`${rel}: falta lang="es-MX".`);
  if (!/<title>[^<]{5,}<\/title>/.test(html)) errores.push(`${rel}: falta <title>.`);
  if (!/<link[^>]+rel="canonical"/.test(html) && !rel.endsWith('404.html'))
    errores.push(`${rel}: falta canonical.`);
  if (html.includes(RAYA)) errores.push(`${rel}: tiene una raya.`);
}
const paginas = archivos.filter((a) => a.endsWith('.html')).length;
if (errores.length) {
  console.error('Revisión del build con errores:\n- ' + errores.join('\n- '));
  exit(1);
}
console.log(`Build revisado (${DIST}): ${archivos.length} archivos, ${paginas} páginas HTML.`);
