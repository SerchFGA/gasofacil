// Ingesta de la CNE desde la línea de comandos: guarda el crudo (--crudo, con --huella para R2)
// y carga una base SQLite local (--sqlite).
//
//   pnpm ingesta -- --prices tests/fixtures/prices.xml --places tests/fixtures/places.xml --sqlite .local/ingesta.db
//   pnpm ingesta -- --descargar --sqlite .local/ingesta.db      # la fecha la da la hora de publicación
//   pnpm ingesta -- --descargar --crudo .local                  # solo guarda el XML del día, comprimido
//   (--fecha AAAA-MM-DD solo con --prices y --places, para pruebas o un día nunca cargado)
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

/** Descarga los bytes exactos (el crudo se guarda tal cual; el texto se decodifica aparte). */
async function descargar(url: string): Promise<Buffer> {
  const r = await fetch(url, { headers: { 'user-agent': 'gasofacil-ingesta' } });
  if (!r.ok) throw new Error(`${url} respondió ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

const comoTexto = (b: Buffer) => new TextDecoder('utf-8').decode(b);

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
  const descarga = argv.includes('--descargar');
  const conFecha = argv.includes('--fecha');
  if (descarga && conFecha) {
    // Lo descargado hoy es el dato vigente de hoy: etiquetarlo con otra fecha falsearía el historial.
    console.error('--fecha no se combina con --descargar: la fecha la da la hora de publicación.');
    exit(2);
  }
  const fechaCne = conFecha
    ? (opcion('--fecha') ?? '')
    : fechaCneDe(ahora, horaPublicacion(params));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaCne)) {
    console.error(`Fecha mal formada: «${fechaCne}». Usa AAAA-MM-DD.`);
    exit(2);
  }
  const [preciosCrudo, ubicacionesCrudo] = descarga
    ? await Promise.all([descargar(URL_PRECIOS), descargar(URL_UBICACIONES)])
    : [readFileSync(opcion('--prices') ?? ''), readFileSync(opcion('--places') ?? '')];
  const preciosXml = comoTexto(preciosCrudo);
  const ubicacionesXml = comoTexto(ubicacionesCrudo);

  // El crudo primero: es la fuente para reconstruir el historial, pase lo que pase después.
  if (dirCrudo) {
    const huella = argv.includes('--huella'); // para R2: cada contenido con su propia llave
    for (const g of guardarCrudo(dirCrudo, fechaCne, preciosCrudo, ubicacionesCrudo, { huella })) {
      console.error(`crudo ${g.estado}: ${g.ruta}`);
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
