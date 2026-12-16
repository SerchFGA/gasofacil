// Lector mínimo de shapefile de polígonos (.shp) y de su tabla de atributos (.dbf), sin
// dependencias. Solo cubre lo que trae el Marco Geoestadístico del INEGI: tipo 5 (polígono) y
// campos de texto.

export interface Poligono {
  // Cada anillo es una lista plana [x0, y0, x1, y1, ...]. Exteriores y huecos van juntos: el
  // punto en polígono usa la regla par-impar sobre todos, así que no importa su sentido.
  anillos: Float64Array[];
  caja: [number, number, number, number]; // xmin, ymin, xmax, ymax
}

const TIPO_POLIGONO = 5;
const TIPO_NULO = 0;

export function leerShp(datos: Uint8Array): Poligono[] {
  const v = new DataView(datos.buffer, datos.byteOffset, datos.byteLength);
  if (datos.byteLength < 100 || v.getInt32(0, false) !== 9994)
    throw new Error('El archivo no es un shapefile.');
  if (v.getInt32(32, true) !== TIPO_POLIGONO)
    throw new Error('El shapefile no es de polígonos (tipo 5).');
  const fin = Math.min(datos.byteLength, v.getInt32(24, false) * 2);
  const poligonos: Poligono[] = [];
  let o = 100;
  while (o + 8 <= fin) {
    const largo = v.getInt32(o + 4, false) * 2;
    const c = o + 8;
    const tipo = v.getInt32(c, true);
    if (tipo === TIPO_NULO) {
      poligonos.push({ anillos: [], caja: [Infinity, Infinity, -Infinity, -Infinity] });
    } else {
      if (tipo !== TIPO_POLIGONO)
        throw new Error(`Registro de tipo ${tipo} en un shapefile de polígonos.`);
      const caja: Poligono['caja'] = [
        v.getFloat64(c + 4, true),
        v.getFloat64(c + 12, true),
        v.getFloat64(c + 20, true),
        v.getFloat64(c + 28, true),
      ];
      const partes = v.getInt32(c + 36, true);
      const puntos = v.getInt32(c + 40, true);
      const inicioPuntos = c + 44 + 4 * partes;
      const anillos: Float64Array[] = [];
      for (let i = 0; i < partes; i++) {
        const desde = v.getInt32(c + 44 + 4 * i, true);
        const hasta = i + 1 < partes ? v.getInt32(c + 48 + 4 * i, true) : puntos;
        const anillo = new Float64Array((hasta - desde) * 2);
        for (let k = 0; k < anillo.length; k++)
          anillo[k] = v.getFloat64(inicioPuntos + 8 * (2 * desde + k), true);
        anillos.push(anillo);
      }
      poligonos.push({ anillos, caja });
    }
    o = c + largo;
  }
  return poligonos;
}

export function leerDbf(datos: Uint8Array, codificacion = 'latin1'): Record<string, string>[] {
  const v = new DataView(datos.buffer, datos.byteOffset, datos.byteLength);
  const registros = v.getUint32(4, true);
  const cabecera = v.getUint16(8, true);
  const largoRegistro = v.getUint16(10, true);
  const texto = new TextDecoder(codificacion);
  const campos: { nombre: string; desde: number; largo: number }[] = [];
  let desde = 1; // el primer byte de cada registro marca si está borrado
  for (let o = 32; o < cabecera - 1 && datos[o] !== 0x0d; o += 32) {
    const nombre = texto.decode(datos.subarray(o, o + 11)).replace(/\0.*$/s, '');
    const largo = datos[o + 16]!;
    campos.push({ nombre, desde, largo });
    desde += largo;
  }
  const filas: Record<string, string>[] = [];
  for (let i = 0; i < registros; i++) {
    const r = cabecera + i * largoRegistro;
    // Un registro borrado desalinearía el .dbf con el .shp, que se leen por posición.
    if (datos[r] === 0x2a) throw new Error(`Registro ${i + 1} del .dbf borrado.`);
    const fila: Record<string, string> = {};
    for (const c of campos)
      fila[c.nombre] = texto
        .decode(datos.subarray(r + c.desde, r + c.desde + c.largo))
        .replace(/[\0\s]+$/, '')
        .trim();
    filas.push(fila);
  }
  return filas;
}

// El .cpg dice en qué codificación viene el .dbf. El INEGI usa 88591 (latin1); si un Marco
// nuevo cambia, se falla en lugar de escribir nombres y slugs corruptos.
export function codificacionDeCpg(texto: string): 'latin1' | 'utf-8' {
  const c = texto
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (c === '88591' || c === 'ISO88591' || c === 'LATIN1') return 'latin1';
  if (c === 'UTF8' || c === '65001') return 'utf-8';
  throw new Error(`Codificación del .cpg desconocida: ${texto.trim()}.`);
}
