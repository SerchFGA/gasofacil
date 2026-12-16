// Slugs de estados y municipios para las URLs públicas. Salen del nombre del Marco
// Geoestadístico del INEGI; una vez publicados no se cambian sin una redirección 301.

export function aSlug(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// El nombre oficial de cuatro estados no es el que la gente busca ni el que se lee en una URL.
const NOMBRE_CORTO_ESTADO: Record<string, string> = {
  '05': 'Coahuila',
  '15': 'Estado de México',
  '16': 'Michoacán',
  '30': 'Veracruz',
};

export function slugsEstados(estados: { cveEnt: string; nombre: string }[]): Map<string, string> {
  const slugs = new Map<string, string>();
  const usados = new Set<string>();
  for (const e of estados) {
    const slug = aSlug(NOMBRE_CORTO_ESTADO[e.cveEnt] ?? e.nombre);
    if (usados.has(slug)) throw new Error(`Dos estados con el slug ${slug}.`);
    usados.add(slug);
    slugs.set(e.cveEnt, slug);
  }
  return slugs;
}

// Dentro de un estado el slug es único: si dos municipios se llaman igual (pasa en Oaxaca),
// los dos llevan su clave municipal al final, así ninguno depende del orden de llegada.
export function slugsMunicipios(
  municipios: { cvegeo: string; nombre: string }[],
): Map<string, string> {
  const porEstado = new Map<string, number>();
  for (const m of municipios) {
    const k = `${m.cvegeo.slice(0, 2)}/${aSlug(m.nombre)}`;
    porEstado.set(k, (porEstado.get(k) ?? 0) + 1);
  }
  const slugs = new Map<string, string>();
  for (const m of municipios) {
    const base = aSlug(m.nombre);
    const repetido = porEstado.get(`${m.cvegeo.slice(0, 2)}/${base}`)! > 1;
    slugs.set(m.cvegeo, repetido ? `${base}-${m.cvegeo.slice(2)}` : base);
  }
  return slugs;
}
