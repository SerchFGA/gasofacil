// Lo que responde `/gasolineras/{estado}/{municipio}/precios.json` (RF-010): nombre, enlace, avisos
// y precio anterior ya calculados con las reglas de las páginas.
import { avisosPrecio, fueraDeRango, type Producto } from '../banderas';
import type { PreciosFavorito, RespuestaPrecios } from '../favoritos';
import { rotulo } from '../presentacion';
import { rutaFicha, segmentoPermiso } from '../seo/urls';
import {
  CONSULTAS_SITIO,
  leerFechaDato,
  leerMunicipio,
  type BaseDatos,
  type EstacionLista,
} from './consultas';
import { nombreMostrado } from './nombre';

const PRODUCTOS: Producto[] = ['regular', 'premium', 'diesel'];

export async function leerPreciosMunicipio(
  db: BaseDatos,
  estado: string,
  municipio: string,
): Promise<RespuestaPrecios | null> {
  const pagina = await leerMunicipio(db, estado, municipio);
  if (!pagina) return null;
  const [fecha, { results }] = await Promise.all([
    leerFechaDato(db),
    db
      .prepare(CONSULTAS_SITIO.cambiosMunicipio)
      .bind(pagina.estado.cve, pagina.municipio.cve)
      .all<{ place_id: number; producto: Producto; antes: number | null }>(),
  ]);
  const cambios = new Map(results.map((c) => [`${c.place_id}:${c.producto}`, c.antes]));
  const vistos = new Set<string>();
  const estaciones = [...pagina.estaciones]
    // Con el permiso repetido manda la misma que en la ficha: la de menor place_id.
    .sort((a, b) => a.place_id - b.place_id)
    .flatMap((e: EstacionLista) => {
      const id = segmentoPermiso(e.permiso);
      if (vistos.has(id)) return [];
      vistos.add(id);
      const nombre = nombreMostrado({
        tipoVial: e.tipo_vial,
        calle: e.calle,
        numero: e.numero,
        permiso: e.permiso,
      });
      const precios: PreciosFavorito = {};
      for (const p of PRODUCTOS) {
        const centavos = e[p];
        if (centavos === null) continue;
        const banderas = e[`${p}_banderas`];
        const llave = `${e.place_id}:${p}`;
        precios[p] = [
          centavos,
          fueraDeRango(banderas) ? 1 : 0,
          avisosPrecio(p, { centavos, banderas }, e.estacion_banderas, pagina.medianas[p]).map(
            (a) => a.corto,
          ),
          // Sin cambio en la fecha del dato, el del día anterior es el mismo.
          cambios.has(llave) ? cambios.get(llave)! : centavos,
        ];
      }
      const ruta = rutaFicha({ estado, municipio, nombre, permiso: e.permiso });
      return [{ id, nombre: rotulo(nombre).titulo, ruta, precios }];
    });
  return { fecha, estaciones };
}
