// Ingesta de la CNE desde la línea de comandos (por ahora, solo contra SQLite local).
//
//   pnpm ingesta -- --prices tests/fixtures/prices.xml --places tests/fixtures/places.xml --sqlite .local/ingesta.db
//   pnpm ingesta -- --descargar --sqlite .local/ingesta.db [--fecha 2026-12-15]
//   pnpm ingesta -- --descargar --crudo .local/crudo   # solo guarda el XML del día, comprimido
//
// Escribir en la D1 remota es zona delicada: llega con el workflow ingesta.yml (T-006/T-007).
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { argv, exit } from 'node:process';
import { guardarCrudo } from './crudo.ts';
import { abrirSqlite, aplicarMigraciones } from './db-sqlite.ts';
import { fechaCneDe } from './fecha.ts';
import { correrIngesta } from './ingesta.ts';
import { horaPublicacion, leerParametros, umbralesDe } from './parametros.ts';

const URL_PRECIOS = 'https://publicacionexterna.azurewebsites.net/publicaciones/prices';
const URL_UBICACIONES = 'https://publicacionexterna.azurewebsites.net/publicaciones/places';

const opcion = (nombre: string) => {
  const i = argv.indexOf(nombre);
  return i > -1 ? argv[i + 1] : undefined;
};

async function descargar(url: string): Promise<string> {
  const r = await fetch(url, { headers: { 'user-agent': 'gasofacil-ingesta' } });
  if (!r.ok) throw new Error(`${url} respondió ${r.status}`);
  return r.text();
}

async function principal() {
  const ruta = opcion('--sqlite');
  const dirCrudo = opcion('--crudo');
  if (!ruta && !dirCrudo) {
    console.error(
      'Indica --sqlite <ruta> (carga local), --crudo <carpeta> (guardar el XML), o ambos.',
    );
    exit(2);
  }
  const ahora = new Date();
  const params = leerParametros(readFileSync('config/parametros.json', 'utf8'));
  const fechaCne = opcion('--fecha') ?? fechaCneDe(ahora, horaPublicacion(params));
  const [preciosXml, ubicacionesXml] = argv.includes('--descargar')
    ? await Promise.all([descargar(URL_PRECIOS), descargar(URL_UBICACIONES)])
    : [
        readFileSync(opcion('--prices') ?? '', 'utf8'),
        readFileSync(opcion('--places') ?? '', 'utf8'),
      ];

  // El crudo primero: es la fuente para reconstruir el historial, pase lo que pase después.
  if (dirCrudo) {
    for (const archivo of guardarCrudo(dirCrudo, fechaCne, preciosXml, ubicacionesXml)) {
      console.error(`crudo guardado: ${archivo}`);
    }
  }
  if (!ruta) {
    console.log(JSON.stringify({ estado: 'crudo-guardado', fechaCne }, null, 2));
    exit(0);
  }

  const umbrales = umbralesDe(params);
  mkdirSync(dirname(ruta), { recursive: true });
  const db = abrirSqlite(ruta);
  aplicarMigraciones(db, 'migrations');
  const resumen = correrIngesta({ db, preciosXml, ubicacionesXml, fechaCne, umbrales, ahora });
  console.log(JSON.stringify(resumen, null, 2));
  exit(resumen.estado === 'abortada' ? 1 : 0);
}

principal().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  exit(1);
});
