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

// `guardados` son los slugs que ya están en D1: se conservan aunque el nombre cambie (un slug
// publicado no cambia solo) y uno nuevo no puede repetirlos.
export function slugsEstados(
  estados: { cveEnt: string; nombre: string }[],
  guardados: ReadonlyMap<string, string> = new Map(),
): Map<string, string> {
  const slugs = new Map<string, string>();
  const usados = new Map<string, string>(); // slug -> cve_ent
  for (const [cve, slug] of guardados) usados.set(slug, cve);
  for (const e of estados) {
    const slug = guardados.get(e.cveEnt) ?? aSlug(NOMBRE_CORTO_ESTADO[e.cveEnt] ?? e.nombre);
    if (slug === '') throw new Error(`El estado ${e.cveEnt} no da un slug.`);
    const dueno = usados.get(slug);
    if (dueno !== undefined && dueno !== e.cveEnt)
      throw new Error(`Dos estados con el slug ${slug}.`);
    usados.set(slug, e.cveEnt);
    slugs.set(e.cveEnt, slug);
  }
  return slugs;
}

// Dentro de un estado el slug es único: si dos municipios se llaman igual (pasa en Oaxaca),
// los dos llevan su clave municipal al final, así ninguno depende del orden de llegada. Un
// municipio ya guardado conserva su slug; uno nuevo lleva la clave si su nombre coincide con el
// de cualquier otro del estado, guardado o nuevo.
export function slugsMunicipios(
  municipios: { cvegeo: string; nombre: string }[],
  guardados: ReadonlyMap<string, { nombre: string; slug: string }> = new Map(),
): Map<string, string> {
  const estado = (cvegeo: string) => cvegeo.slice(0, 2);
  // Cuántos municipios distintos del estado dan cada nombre: los de la capa y los guardados.
  const porNombre = new Map<string, Set<string>>();
  const anotar = (cvegeo: string, nombre: string) => {
    const k = `${estado(cvegeo)}/${aSlug(nombre)}`;
    porNombre.set(k, (porNombre.get(k) ?? new Set()).add(cvegeo));
  };
  for (const m of municipios) anotar(m.cvegeo, m.nombre);
  for (const [cvegeo, g] of guardados) anotar(cvegeo, g.nombre);
  // Slugs ocupados en cada estado (los guardados primero).
  const ocupados = new Map<string, string>(); // estado/slug -> cvegeo
  for (const [cvegeo, g] of guardados) ocupados.set(`${estado(cvegeo)}/${g.slug}`, cvegeo);

  const slugs = new Map<string, string>();
  for (const m of municipios) {
    const guardado = guardados.get(m.cvegeo);
    if (guardado) {
      slugs.set(m.cvegeo, guardado.slug);
      continue;
    }
    const base = aSlug(m.nombre);
    if (base === '') throw new Error(`El municipio ${m.cvegeo} no da un slug.`);
    const repetido =
      porNombre.get(`${estado(m.cvegeo)}/${base}`)!.size > 1 ||
      ocupados.has(`${estado(m.cvegeo)}/${base}`);
    const slug = repetido ? `${base}-${m.cvegeo.slice(2)}` : base;
    const k = `${estado(m.cvegeo)}/${slug}`;
    const dueno = ocupados.get(k);
    if (dueno !== undefined && dueno !== m.cvegeo)
      throw new Error(`Dos municipios del estado ${estado(m.cvegeo)} con el slug ${slug}.`);
    ocupados.set(k, m.cvegeo);
    slugs.set(m.cvegeo, slug);
  }
  return slugs;
}
