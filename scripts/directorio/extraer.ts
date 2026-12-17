// Arma el extracto del DENUE desde el archivo masivo del INEGI (local, una vez por edición).
//
//   unzip -p .local/denue/denue_00_46591-46911_0526_csv.zip 'conjunto_de_datos/*.csv' > .local/denue/denue.csv
//   node scripts/directorio/extraer.ts .local/denue/denue.csv .local/denue/denue-468411.csv.gz
//
// El archivo del INEGI trae razones sociales y datos de contacto: vive solo en .local/ (git lo
// ignora) y nunca se sube. El extracto solo lleva la dirección de la clase 468411; imprime sus filas
// y su huella para config/directorio.json. Después se sube a R2 (acción que se pide antes).
import { createHash } from 'node:crypto';
import { createReadStream, writeFileSync } from 'node:fs';
import { argv, exit } from 'node:process';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { crearExtractor, escribirExtracto } from './extracto.ts';

export async function extraerArchivo(entrada: string, salida: string) {
  const ex = crearExtractor();
  // El DENUE viene en latin1 (ISO-8859-1).
  const lineas = createInterface({
    input: createReadStream(entrada, { encoding: 'latin1' }),
    crlfDelay: Infinity,
  });
  for await (const l of lineas) ex.linea(l);
  ex.terminar();
  const texto = escribirExtracto(ex.unidades);
  writeFileSync(salida, gzipSync(texto, { level: 9 }));
  return { filas: ex.unidades.length, sha256: createHash('sha256').update(texto).digest('hex') };
}

if (argv[1] && import.meta.url === pathToFileURL(argv[1]).href) {
  const [entrada, salida] = argv.slice(2).filter((a) => a !== '--');
  if (!entrada || !salida) {
    console.error('Uso: node scripts/directorio/extraer.ts <csv del INEGI> <salida .csv.gz>');
    exit(1);
  }
  extraerArchivo(entrada, salida)
    .then((r) => console.log(JSON.stringify(r, null, 2)))
    .catch((e: unknown) => {
      console.error(e instanceof Error ? e.message : e);
      exit(1);
    });
}
