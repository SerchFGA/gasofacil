// Ingesta de la CNE desde la línea de comandos: guarda el crudo (--crudo, con --huella para R2)
// y carga una base: SQLite local (--sqlite) o la D1 remota (--d1).
//
//   pnpm ingesta --prices tests/fixtures/prices.xml --places tests/fixtures/places.xml --sqlite .local/ingesta.db
//   pnpm ingesta --descargar --sqlite .local/ingesta.db      # la fecha la da la hora de publicación
//   pnpm ingesta --descargar --crudo .local                  # solo guarda el XML del día, comprimido
//   (--fecha AAAA-MM-DD solo con --prices y --places, para pruebas o el crudo archivado)
//
// --d1 escribe en producción (zona delicada): solo lo corre el workflow ingesta.yml, con
// CLOUDFLARE_D1_TOKEN, CLOUDFLARE_ACCOUNT_ID y D1_BASE_ID en el entorno.
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { argv, env, exit } from 'node:process';
import { guardarCrudo } from './crudo.ts';
import { clienteD1, correrIngestaD1 } from './db-d1.ts';
import { abrirSqlite, aplicarMigraciones } from './db-sqlite.ts';
import { fechaCneDe } from './fecha.ts';
import { correrIngesta, type Resumen } from './ingesta.ts';
import { leerOpciones } from './opciones.ts';
import { horaPublicacion, leerParametros, umbralesDe } from './parametros.ts';

const URL_PRECIOS = 'https://publicacionexterna.azurewebsites.net/publicaciones/prices';
const URL_UBICACIONES = 'https://publicacionexterna.azurewebsites.net/publicaciones/places';

/** Descarga los bytes exactos (el crudo se guarda tal cual; el texto se decodifica aparte). */
async function descargar(url: string): Promise<Buffer> {
  const r = await fetch(url, { headers: { 'user-agent': 'gasofacil-ingesta' } });
  if (!r.ok) throw new Error(`${url} respondió ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

const comoTexto = (b: Buffer) => new TextDecoder('utf-8').decode(b);

function requerida(nombre: string): string {
  const v = env[nombre];
  if (!v) throw new Error(`Falta la variable de entorno ${nombre}.`);
  return v;
}

async function principal() {
  const o = leerOpciones(argv.slice(2));
  const destinos = [o.sqlite, o.d1 ? 'd1' : undefined].filter(Boolean);
  if (destinos.length > 1) throw new Error('Elige un destino: --sqlite o --d1, no los dos.');
  if (destinos.length === 0 && !o.crudo) {
    console.error(
      'Indica --sqlite <ruta> o --d1 (carga), --crudo <carpeta> (guardar el XML), o ambos.',
    );
    exit(2);
  }
  if (o.descargar && o.fecha !== undefined) {
    // Lo descargado hoy es el dato vigente de hoy: etiquetarlo con otra fecha falsearía el historial.
    throw new Error(
      '--fecha no se combina con --descargar: la fecha la da la hora de publicación.',
    );
  }
  if (!o.descargar && (!o.prices || !o.places)) {
    throw new Error('Sin --descargar hacen falta --prices y --places.');
  }
  const ahora = new Date();
  const params = leerParametros(readFileSync('config/parametros.json', 'utf8'));
  const fechaCne = o.fecha ?? fechaCneDe(ahora, horaPublicacion(params));
  const [preciosCrudo, ubicacionesCrudo] = o.descargar
    ? await Promise.all([descargar(URL_PRECIOS), descargar(URL_UBICACIONES)])
    : [readFileSync(o.prices!), readFileSync(o.places!)];
  const preciosXml = comoTexto(preciosCrudo);
  const ubicacionesXml = comoTexto(ubicacionesCrudo);

  // El crudo primero: es la fuente para reconstruir el historial, pase lo que pase después.
  if (o.crudo) {
    const guardados = guardarCrudo(o.crudo, fechaCne, preciosCrudo, ubicacionesCrudo, {
      huella: o.huella, // para R2: cada contenido con su propia llave
    });
    for (const g of guardados) console.error(`crudo ${g.estado}: ${g.ruta}`);
  }
  if (destinos.length === 0) {
    console.log(JSON.stringify({ estado: 'crudo-guardado', fechaCne }, null, 2));
    exit(0);
  }

  const umbrales = umbralesDe(params);
  const entrada = { preciosXml, ubicacionesXml, fechaCne, umbrales, ahora };
  let resumen: Resumen;
  if (o.d1) {
    const cliente = clienteD1({
      cuenta: requerida('CLOUDFLARE_ACCOUNT_ID'),
      base: requerida('D1_BASE_ID'),
      token: requerida('CLOUDFLARE_D1_TOKEN'),
    });
    resumen = await correrIngestaD1({ cliente, ...entrada });
  } else {
    mkdirSync(dirname(o.sqlite!), { recursive: true });
    const db = abrirSqlite(o.sqlite!);
    aplicarMigraciones(db, 'migrations');
    resumen = correrIngesta({ db, ...entrada });
  }
  console.log(JSON.stringify(resumen, null, 2));
  exit(resumen.estado === 'abortada' ? 1 : 0);
}

principal().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  exit(1);
});
