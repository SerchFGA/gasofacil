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

/** Separa el último segmento de la ficha en slug y permiso; null si no trae permiso. */
export function separarSegmentoFicha(segmento: string): { slug: string; permiso: string } | null {
  const m = segmento.match(PERMISO_AL_FINAL);
  if (!m) return null;
  const slug = segmento.slice(0, m.index).replace(/-+$/, '');
  return { slug, permiso: permisoDeSegmento(m[1]!) };
}

/** Slug de la ficha desde el nombre mostrado: sin «Gasolinera» y sin repetir el permiso. */
export function slugFicha(nombreMostrado: string): string {
  const resto = nombreMostrado.replace(/^\s*gasolinera\s*/i, '');
  if (resto === '' || resto.includes('/')) return 'gasolinera';
  return aSlug(resto) || 'gasolinera';
}

export interface DatosRutaFicha {
  estado: string;
  municipio: string;
  nombre: string;
  permiso: string;
}

export function rutaFicha(d: DatosRutaFicha): string {
  return `/gasolineras/${d.estado}/${d.municipio}/${slugFicha(d.nombre)}-${segmentoPermiso(d.permiso)}/`;
}
