// URLs públicas de las páginas de datos (RF-009, skill seo-programatico). La ficha es
// `/gasolineras/{estado}/{municipio}/{slug}-{permiso}/`: el permiso la resuelve y el slug solo se
// lee; si estado, municipio o slug no coinciden con la canónica, la página responde 301.

/** Texto a slug: sin acentos, minúsculas, solo letras, dígitos y guiones. */
export function aSlug(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** `PL/658/EXP/ES/2015` → `pl-658-exp-es-2015`. Los permisos solo traen letras, dígitos y `/`. */
export function segmentoPermiso(permiso: string): string {
  return permiso.trim().toLowerCase().replaceAll('/', '-');
}

/** Inverso de `segmentoPermiso`. */
export function permisoDeSegmento(segmento: string): string {
  return segmento.trim().toUpperCase().replaceAll('-', '/');
}

// Formatos vistos en la D1 el 2026-12-17 (los 15,057 pasan): PL/n/EXP/ES/aaaa, CNE/PL/n/EXP/ES/aaaa,
// PL/n/EXP/ES/MM/aaaa, 360 con ESA en lugar de ES y uno PL/n/TRA/OM/aaaa. Va anclado al final
// para que un slug con «pl» no lo confunda.
const PERMISO_AL_FINAL = /(?:^|-)((?:cne-)?pl-\d+(?:-[a-z]{2,4})+-\d{4})$/i;

/**
 * Separa el último segmento de la ficha en slug y permiso; null si no trae permiso. `segmento` es
 * la parte del permiso tal como la recibe `leerFicha`.
 */
export function separarSegmentoFicha(
  segmento: string,
): { slug: string; segmento: string; permiso: string } | null {
  const m = segmento.match(PERMISO_AL_FINAL);
  if (!m) return null;
  const slug = segmento.slice(0, m.index).replace(/-+$/, '');
  return { slug, segmento: m[1]!.toLowerCase(), permiso: permisoDeSegmento(m[1]!) };
}

/**
 * Slug de la ficha desde el nombre mostrado: sin «Gasolinera» y sin repetir el permiso (el nombre
 * de respaldo es «Gasolinera» más el permiso). Una calle con `/` («Mexicali / San Luis») se
 * conserva. Si termina en «cne» se alarga con «-gasolinera» (ver `PERMISO_AL_FINAL`).
 */
export function slugFicha(nombreMostrado: string, permiso: string): string {
  const resto = nombreMostrado.replace(/^\s*gasolinera\s*/i, '').trim();
  if (resto === '' || resto === permiso.trim()) return 'gasolinera';
  const slug = aSlug(resto) || 'gasolinera';
  // Un slug que termina en «cne» se leería como el inicio de un permiso `CNE/PL/...`.
  return /(^|-)cne$/.test(slug) ? `${slug}-gasolinera` : slug;
}

export interface DatosRutaFicha {
  estado: string;
  municipio: string;
  nombre: string;
  permiso: string;
}

export function rutaFicha(d: DatosRutaFicha): string {
  return `/gasolineras/${d.estado}/${d.municipio}/${slugFicha(d.nombre, d.permiso)}-${segmentoPermiso(d.permiso)}/`;
}
