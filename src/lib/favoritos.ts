// Favoritos sin cuenta (RF-010). La lista vive en el teléfono y no se manda: dice por dónde anda
// su dueño. La página pide los precios del municipio completo y aquí se escogen los guardados.
import type { Producto } from './banderas';
import { pesos } from './presentacion';

/** [centavos, 1 si está fuera de rango, avisos cortos, precio anterior o null]. */
export type PrecioFavorito = [number, 0 | 1, string[], number | null];
export type PreciosFavorito = Partial<Record<Producto, PrecioFavorito>>;

export interface EstacionPrecios {
  id: string;
  nombre: string;
  ruta: string;
  precios: PreciosFavorito;
}
/** Lo que responde `/gasolineras/{estado}/{municipio}/precios.json`. */
export interface RespuestaPrecios {
  fecha: string | null;
  estaciones: EstacionPrecios[];
}

export interface Favorito extends EstacionPrecios {
  lugar: string;
  /** Fecha del dato de sus precios, o null si no se ha podido leer. */
  fecha: string | null;
  /** Ya no viene entre las estaciones de su municipio. */
  fuera?: boolean;
}

export const LLAVE_FAVORITOS = 'gasofacil:favoritos';
const RUTA = /^(\/gasolineras\/[a-z0-9-]+\/[a-z0-9-]+\/)[a-z0-9-]+\/$/;

const DIA = /^\d{4}-\d{2}-\d{2}$/;

const objeto = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function esPrecio(v: unknown): v is PrecioFavorito {
  return (
    Array.isArray(v) &&
    Number.isInteger(v[0]) &&
    Array.isArray(v[2]) &&
    v[2].every((a) => typeof a === 'string') &&
    (v[3] === null || Number.isInteger(v[3]))
  );
}

/** Lo guardado puede venir de otra versión o a medias: lo que no se entiende se ignora. */
export function leerFavoritos(texto: string | null): Favorito[] {
  let crudo: unknown;
  try {
    crudo = JSON.parse(texto ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(crudo)) return [];
  const vistos = new Set<string>();
  return crudo.flatMap((f: unknown) => {
    if (!objeto(f) || typeof f.id !== 'string' || vistos.has(f.id)) return [];
    if (typeof f.nombre !== 'string' || typeof f.lugar !== 'string') return [];
    if (typeof f.ruta !== 'string' || !RUTA.test(f.ruta)) return [];
    vistos.add(f.id);
    const precios = objeto(f.precios) ? f.precios : {};
    return [
      {
        id: f.id,
        nombre: f.nombre,
        lugar: f.lugar,
        ruta: f.ruta,
        fecha:
          typeof f.fecha === 'string' && DIA.test(f.fecha) && !Number.isNaN(Date.parse(f.fecha))
            ? f.fecha
            : null,
        precios: Object.fromEntries(
          (['regular', 'premium', 'diesel'] as const).flatMap((p) =>
            esPrecio(precios[p]) ? [[p, precios[p]]] : [],
          ),
        ),
        ...(f.fuera === true ? { fuera: true } : {}),
      },
    ];
  });
}

/** Dónde están los precios del municipio de un favorito. */
export const rutaPrecios = (ruta: string): string => `${ruta.match(RUTA)![1]}precios.json`;

/** Los favoritos de un municipio con el dato nuevo; los de otros municipios quedan igual. */
export function actualizar(
  favoritos: Favorito[],
  origen: string,
  respuesta: RespuestaPrecios,
): Favorito[] {
  const por = new Map(respuesta.estaciones.map((e) => [e.id, e]));
  return favoritos.map((f) => {
    if (rutaPrecios(f.ruta) !== origen) return f;
    const nueva = por.get(f.id);
    if (!nueva) return { ...f, fuera: true };
    return { ...nueva, lugar: f.lugar, fecha: respuesta.fecha };
  });
}

/**
 * Lo que se escribe desde la página: lo que hay en el teléfono, con los precios nuevos y el
 * cambio que se acaba de tocar. Parte del teléfono y no de la página, que pudo quedarse vieja en otra pestaña.
 */
export function combinar(
  telefono: Favorito[],
  vista: Favorito[],
  cambio?: { id: string; guardada: boolean },
): Favorito[] {
  const nuevos = new Map(vista.map((f) => [f.id, f]));
  const ids = new Set(telefono.map((f) => f.id));
  return [
    ...telefono.map((f) => nuevos.get(f.id) ?? f),
    ...vista.filter((f) => cambio?.guardada && f.id === cambio.id && !ids.has(f.id)),
  ].filter((f) => f.id !== cambio?.id || cambio.guardada);
}

/** La fecha del dato si es la misma en todas; si no, cada renglón dice la suya. */
export function fechaComun(favoritos: Favorito[]): string | null {
  const fechas = new Set(favoritos.map((f) => f.fecha));
  return fechas.size === 1 ? [...fechas][0]! : null;
}

/** «Bajó $0.20 contra el dato anterior». Sin dato anterior no se afirma nada. */
export function textoCambio(p: PrecioFavorito): string | null {
  const [centavos, , , antes] = p;
  if (antes === null) return null;
  if (antes === centavos) return 'Igual que el dato anterior';
  return `${centavos < antes ? 'Bajó' : 'Subió'} ${pesos(Math.abs(centavos - antes))} contra el dato anterior`;
}

export interface Ahorro {
  barata: Favorito;
  cara: Favorito;
  /** Diferencia por litro, en centavos. */
  centavos: number;
  fecha: string;
}

/**
 * Cuánto se paga de menos en la más barata que en la más cara de las guardadas. Solo entre precios
 * del mismo día (el más reciente) y sin dudas: un dato malo prometería un ahorro que no existe
 * (RN-02). Los avisos que ponen en duda llevan ⚠; «Arriba del tope» es un precio cierto.
 */
export function ahorro(favoritos: Favorito[], producto: Producto): Ahorro | null {
  const sirven = favoritos.filter((f) => {
    const p = f.precios[producto];
    return p && !p[1] && !p[2].some((a) => a.startsWith('⚠')) && !f.fuera && f.fecha;
  });
  const fecha = sirven
    .map((f) => f.fecha!)
    .sort()
    .at(-1);
  if (!fecha) return null;
  const lista = ordenar(
    sirven.filter((f) => f.fecha === fecha),
    producto,
  );
  const [barata, cara] = [lista[0]!, lista.at(-1)!];
  const centavos = cara.precios[producto]![0] - barata.precios[producto]![0];
  return centavos > 0 ? { barata, cara, centavos, fecha } : null;
}

/** Cómo nombrar a las dos del ahorro: si se llaman igual, con su municipio o con su permiso. */
export function nombresAhorro({ barata, cara }: Ahorro): [string, string] {
  if (barata.nombre !== cara.nombre) return [barata.nombre, cara.nombre];
  const distintivo = (f: Favorito) =>
    barata.lugar !== cara.lugar ? f.lugar : `permiso ${f.id.match(/\d+(?=-exp-)/)?.[0] ?? f.id}`;
  return [`${barata.nombre} (${distintivo(barata)})`, `${cara.nombre} (${distintivo(cara)})`];
}

/** De la más barata a la más cara; las dudosas, sin ese combustible o fuera, al final. */
export function ordenar(favoritos: Favorito[], producto: Producto): Favorito[] {
  const peso = (f: Favorito) => {
    const p = f.precios[producto];
    return f.fuera || !p || p[1] ? Infinity : p[0];
  };
  return [...favoritos].sort((a, b) => {
    const [x, y] = [peso(a), peso(b)];
    return x === y ? a.nombre.localeCompare(b.nombre, 'es-MX') : x - y;
  });
}
