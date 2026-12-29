// Lo que responde `/cerca/{zona}.json` (T-013 bloque 3). El servidor manda nombre, enlace y avisos
// ya calculados con las mismas reglas que las páginas; el teléfono solo mide y ordena.
import { avisosPrecio, fueraDeRango, tienePunto, type Medianas } from '../banderas';
import type { DatosZona, EstacionZonaFila, Producto } from '../datos/consultas';
import { asentamiento, nombreMostrado } from '../datos/nombre';
import { edicionDenue, rotulo } from '../presentacion';
import { rutaFicha } from '../seo/urls';
import type { EstacionZona, PrecioZona, RespuestaZona } from './zonas';

function estacion(e: EstacionZonaFila, medianas: Medianas): EstacionZona {
  const nombre = nombreMostrado({
    tipoVial: e.tipo_vial,
    calle: e.calle,
    numero: e.numero,
    permiso: e.permiso,
  });
  const { titulo, sinCalle } = rotulo(nombre, true);
  const colonia = asentamiento(e.tipo_asent, e.colonia);
  // En minúscula: el teléfono le antepone la distancia.
  const sin = colonia ? `${colonia}, sin calle registrada` : 'sin calle registrada';
  const precio = (p: Producto): PrecioZona | null => {
    const centavos = e[p];
    if (centavos === null) return null;
    const banderas = e[`${p}_banderas`];
    const avisos = avisosPrecio(p, { centavos, banderas }, e.estacion_banderas, medianas[p]);
    return [centavos, fueraDeRango(banderas) ? 1 : 0, avisos.map((a) => a.corto)];
  };
  return [
    e.lat!,
    e.lon!,
    titulo,
    sinCalle ? sin : colonia,
    e.estado_slug && e.municipio_slug
      ? rutaFicha({
          estado: e.estado_slug,
          municipio: e.municipio_slug,
          nombre,
          permiso: e.permiso,
        })
      : null,
    precio('regular'),
    precio('premium'),
    precio('diesel'),
  ];
}

export function armarZona({ fecha, filas, medianas }: DatosZona): RespuestaZona {
  const utiles = filas.filter((e) =>
    tienePunto({ lat: e.lat, lon: e.lon, banderas: e.estacion_banderas }),
  );
  const ediciones = utiles.filter((e) => e.calle || e.colonia).map((e) => e.dir_edicion);
  return {
    fecha,
    edicion: edicionDenue(ediciones.sort().at(-1) ?? null),
    estaciones: utiles.map((e) => estacion(e, (e.cvegeo && medianas[e.cvegeo]) || {})),
  };
}
