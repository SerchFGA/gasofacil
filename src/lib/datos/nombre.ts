// Nombre público de una estación (RF-004, RN-03, decisión de Sergio del 2026-12-16): nunca sale del
// permisionario. Es «Gasolinera» más la calle de su dirección del DENUE, o más su permiso si no
// tiene calle. Sin marca por ahora (2026-12-17): vuelve cuando llegue el padrón de la CNE. Se
// calcula al leer, así que corregir una regla no reescribe filas en D1. Recibe solo los campos de
// dirección y el permiso, nunca la estación completa.

export interface DatosNombre {
  tipoVial: string | null;
  calle: string | null;
  numero: string | null;
  permiso: string;
}

const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'en', 'a', 'al']);
const ROMANO = /^(?=[IVXL]+$)L?X{0,3}(IX|IV|V?I{0,3})$/;

function palabra(p: string, primera: boolean): string {
  if (p === '') return p;
  if (ROMANO.test(p) || p.toUpperCase() === 'S/N') return p.toUpperCase();
  // Las partes de «México-Puebla» se tratan como palabras.
  if (p.includes('-'))
    return p
      .split('-')
      .map((x, i) => palabra(x, primera && i === 0))
      .join('-');
  const m = p.toLocaleLowerCase('es-MX');
  if (!primera && PARTICULAS.has(m)) return m;
  return m.charAt(0).toLocaleUpperCase('es-MX') + m.slice(1);
}

/** Pasa el texto en mayúsculas del DENUE a nombre propio. `siguePrefijo`: va tras «Av.» u otro. */
export function nombrePropio(texto: string, siguePrefijo = false): string {
  return texto
    .trim()
    .split(/\s+/)
    .map((p, i) => palabra(p, i === 0 && !siguePrefijo))
    .join(' ');
}

const TIPOS: Record<string, string> = {
  AVENIDA: 'Av.',
  BOULEVARD: 'Blvd.',
  CALZADA: 'Calz.',
  PROLONGACION: 'Prol.',
  PERIFERICO: 'Periférico',
  'EJE VIAL': 'Eje vial',
};

// Cómo aparece el tipo al inicio de la calle cuando el DENUE ya lo capturó ahí.
const INICIOS: Record<string, string[]> = {
  AVENIDA: ['AV', 'AVDA', 'AVENIDA'], // «AVE» no: «Ave María» es nombre
  BOULEVARD: ['BLVD', 'BLV', 'BULEVAR', 'BOULEVARD'],
  CALZADA: ['CALZ', 'CALZADA'],
  PROLONGACION: ['PROL', 'PROLONGACION'],
  CARRETERA: ['CARR', 'CARRETERA'],
  PERIFERICO: ['PERIF', 'PERIFERICO'],
};

const vacio = (v: string | null) => v === null || v.trim() === '';
const sinAcentos = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');

/** «Av. Benito Juárez», sin repetir el tipo si la calle ya lo trae. Null si no hay calle. */
export function viaLegible(tipoVial: string | null, calle: string | null): string | null {
  if (vacio(calle)) return null;
  const nombre = nombrePropio(calle!);
  if (vacio(tipoVial)) return nombre;
  // Sin acentos para buscar: el DENUE escribe «PROLONGACION» y a veces «PROLONGACIÓN».
  const tipo = sinAcentos(tipoVial!.trim().toLocaleUpperCase('es-MX'));
  const calleMay = sinAcentos(calle!.trim().toLocaleUpperCase('es-MX'));
  const primera = calleMay.split(/\s+/)[0]!.replace(/\.$/, '');
  if (calleMay.startsWith(tipo) || (INICIOS[tipo] ?? []).includes(primera)) return nombre;
  // La llave va sin acentos; lo que se muestra conserva los del DENUE («Callejón»).
  return `${TIPOS[tipo] ?? nombrePropio(tipoVial!.trim())} ${nombrePropio(calle!, true)}`;
}

// Los tipos del DENUE que se escriben con acento.
const ASENTAMIENTOS: Record<string, string> = {
  AMPLIACION: 'Ampliación',
  RANCHERIA: 'Ranchería',
  REGION: 'Región',
  SECCION: 'Sección',
  FRACCION: 'Fracción',
  PROLONGACION: 'Prolongación',
};

/** «Col. Centro» o «Fraccionamiento los Arcos», sin repetir el tipo. Null si no hay nombre. */
export function asentamiento(tipoAsent: string | null, nombre: string | null): string | null {
  if (vacio(nombre)) return null;
  const tipo = sinAcentos((tipoAsent ?? '').trim().toLocaleUpperCase('es-MX'));
  const mayusculas = sinAcentos(nombre!.trim().toLocaleUpperCase('es-MX'));
  if (tipo === '' || tipo === 'OTRO' || mayusculas.startsWith(`${tipo} `))
    return nombrePropio(nombre!);
  if (tipo === 'COLONIA') return `Col. ${nombrePropio(nombre!)}`;
  return `${ASENTAMIENTOS[tipo] ?? nombrePropio(tipo)} ${nombrePropio(nombre!, true)}`;
}

export function nombreMostrado(d: DatosNombre): string {
  const via = viaLegible(d.tipoVial, d.calle);
  if (via === null) return `Gasolinera ${d.permiso.trim()}`;
  return vacio(d.numero) ? `Gasolinera ${via}` : `Gasolinera ${via} ${nombrePropio(d.numero!)}`;
}
