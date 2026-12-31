// Cuántos navegadores tienen avisos de precio, en total y por municipio (T-015, planeación 08).
//
//   node tools/totales-avisos.mjs
//
// Lee la D1 remota y no escribe nada. Lo que se guarda dice por dónde anda alguien: por eso el
// mínimo va dentro del SQL y un grupo más chico no sale de la base. No lee la dirección de avisos ni
// sus claves, y no separa por combustible, que permitiría restar. Nunca corre en Actions: los
// registros del repositorio son públicos.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { idDeLaBase } from './sembrar-local.mjs';

/** Una sola línea: `cf` corta el SQL en el primer salto. */
export function consultaTotales(minimo) {
  if (!Number.isInteger(minimo) || minimo < 2) throw new Error('El mínimo no protege a nadie');
  return [
    "SELECT 'Todo el país' AS lugar, COUNT(*) AS suscripciones FROM suscripciones_push",
    `HAVING COUNT(*) >= ${minimo}`,
    "UNION ALL SELECT m.nombre || ', ' || n.nombre, COUNT(DISTINCT s.suscripcion)",
    'FROM seguidas_push s JOIN estaciones e ON e.place_id = s.place_id',
    'JOIN municipios m ON m.cve_ent = e.cve_ent AND m.cve_mun = e.cve_mun',
    'JOIN entidades n ON n.cve_ent = m.cve_ent',
    `GROUP BY m.cvegeo HAVING COUNT(DISTINCT s.suscripcion) >= ${minimo}`,
    'ORDER BY 2 DESC, 1 DESC',
  ].join(' ');
}

export const argumentosTotales = (id, minimo) => [
  'd1',
  'query',
  id,
  '--sql',
  consultaTotales(minimo),
];

function correr(raiz) {
  if (process.env.CI)
    throw new Error('Este comando no corre en Actions: sus registros son públicos.');
  const { TOTALES_MIN_PERSONAS } = JSON.parse(
    readFileSync(join(raiz, 'config', 'parametros.json'), 'utf8'),
  );
  const id = idDeLaBase(readFileSync(join(raiz, 'cloudflare.config.ts'), 'utf8'));
  const cf = join(raiz, 'node_modules', 'cf', 'bin', 'cf');
  console.log(`Solo grupos de ${TOTALES_MIN_PERSONAS} o más. Si no sale nada, ninguno llega.`);
  execFileSync(process.execPath, [cf, ...argumentosTotales(id, TOTALES_MIN_PERSONAS)], {
    cwd: raiz,
    stdio: 'inherit',
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) correr(process.cwd());
