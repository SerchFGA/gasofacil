// Crea el par de llaves de los avisos (T-015). Escribe la privada en un archivo fuera del repositorio,
// con el formato de `cf deploy --secrets-file`, e imprime solo la pública (VAPID_PUBLICA). Después
// de subirla se borra el archivo: Cloudflare la conserva y nadie la vuelve a ver.
//
//   node tools/generar-vapid.mjs <archivo fuera del repositorio>
import { writeFileSync } from 'node:fs';
import { dirname, relative, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const destino = process.argv[2] && resolve(process.argv[2]);
const rel = destino && relative(RAIZ, destino);
if (!destino || (!rel.startsWith('..') && !isAbsolute(rel))) {
  console.error('Da un archivo fuera del repositorio.');
  process.exit(1);
}
const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
  'sign',
  'verify',
]);
const { x, y, d } = await crypto.subtle.exportKey('jwk', par.privateKey);
// `wx`: si el archivo existe no se pisa, puede ser una llave en uso.
writeFileSync(destino, JSON.stringify({ VAPID_PRIVADA: JSON.stringify({ x, y, d }) }), {
  flag: 'wx',
  mode: 0o600,
});
console.log(Buffer.from(await crypto.subtle.exportKey('raw', par.publicKey)).toString('base64url'));
