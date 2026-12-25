// Agregados diarios y versión de los datos (T-013 bloque 2, ADR-15). Zona delicada: escribe en
// producción. Es el último paso de la ingesta diaria:
//
// 1. Para la fecha del dato (la última ingesta `cargada`, la misma que muestran las páginas)
//    calcula mínimo, mediana, promedio y conteo por país (`MX`), estado (`cve_ent`) y municipio
//    (`cvegeo`), solo con precios vigentes, sin FUERA_DE_RANGO y de estaciones sin baja: la misma
//    regla que las páginas usan al vuelo (src/lib/datos/consultas.ts, VIGENTE y VALIDO). Una
//    estación sin municipio cuenta en su estado y en el país.
// 2. Lee lo que ya hay de esa fecha y escribe solo lo que cambió. Un ámbito que se queda sin
//    precios válidos se escribe con n = 0 y nulos: nunca se borra.
// 3. Mueve `publicada` en `version_datos` si algún paso de la corrida escribió o falló, para que
//    el cron del Worker purgue la caché de páginas.
//
// Nunca lee la razón social ni imprime SQL o parámetros (el registro de Actions es público).
import type { SQLInputValue } from 'node:sqlite';
import type { BaseGeo } from '../geografia/asignar.ts';
import { CONSULTAS, PAGINA, type Fila, type Sentencia } from './ingesta.ts';
import { numero, type Parametros } from './parametros.ts';
import { PRODUCTOS, type Producto } from './tipos.ts';

export interface UmbralesAgregados {
  limiteEscriturasDia: number;
  /** Tolerancia entre los precios válidos del país y los precios de la ingesta. */
  variacionConteoPct: number;
  /** Minutos que una versión publicada puede esperar su purga antes del aviso. */
  avisoPurgaMin: number;
}

export function umbralesAgregadosDe(params: Parametros): UmbralesAgregados {
  return {
    limiteEscriturasDia: numero(params, 'LIMITE_ESCRITURAS_DIA'),
    variacionConteoPct: numero(params, 'UMBRAL_VARIACION_CONTEO'),
    avisoPurgaMin: numero(params, 'AVISO_PURGA_MIN'),
  };
}

export interface ResumenAgregados {
  estado: 'escrita' | 'sin-cambio' | 'sin-fecha' | 'abortada';
  fecha: string | null;
  ambitos: number;
  filasEstimadas: number;
  filasEscritas: number;
  publicada: boolean;
  motivos: string[];
}

/** Lo que los pasos previos dejaron en su resumen JSON (solo se leen estos dos campos). */
export type ResumenPaso = { estado?: unknown; filasEscritas?: unknown } | null;

export const CONSULTAS_AGREGADOS = {
  fecha: `SELECT fecha_cne, precios, cargada_en FROM ingestas WHERE estado = 'cargada'
    ORDER BY fecha_cne DESC LIMIT 1`,
  // Paginada por llave. Las mismas condiciones que VIGENTE y VALIDO de las páginas.
  precios: `SELECT p.place_id, p.producto, p.centavos, e.cve_ent, e.cve_mun
    FROM precios_actuales p JOIN estaciones e ON e.place_id = p.place_id
    WHERE e.baja IS NULL AND p.ausente_desde IS NULL
      AND instr(',' || p.banderas || ',', ',FUERA_DE_RANGO,') = 0
      AND (p.place_id, p.producto) > (?, ?)
    ORDER BY p.place_id, p.producto LIMIT ?`,
  // Por la llave primaria (ámbito, clave, producto, fecha) con las claves del catálogo: filtrar
  // solo por fecha recorrería todo el historial, que crece unas 7,000 filas por día.
  guardados: `SELECT ambito, clave, producto, minimo, mediana, promedio, n FROM agregados_diarios
    WHERE ambito = 'pais' AND clave = 'MX' AND producto IN ('regular', 'premium', 'diesel') AND fecha_cne = ?1
  UNION ALL
  SELECT ambito, clave, producto, minimo, mediana, promedio, n FROM agregados_diarios
    WHERE ambito = 'estado' AND clave IN (SELECT cve_ent FROM entidades)
      AND producto IN ('regular', 'premium', 'diesel') AND fecha_cne = ?1
  UNION ALL
  SELECT ambito, clave, producto, minimo, mediana, promedio, n FROM agregados_diarios
    WHERE ambito = 'municipio' AND clave IN (SELECT cvegeo FROM municipios)
      AND producto IN ('regular', 'premium', 'diesel') AND fecha_cne = ?1`,
  // ¿Ya hay agregados de esa fecha? Una fila por la llave primaria.
  hayDeLaFecha: `SELECT 1 AS hay FROM agregados_diarios
    WHERE ambito = 'pais' AND clave = 'MX' AND producto IN ('regular', 'premium', 'diesel') AND fecha_cne = ? LIMIT 1`,
  version: 'SELECT clave, valor, actualizada FROM version_datos',
} as const;

const CABEZA_AGREGADO =
  'INSERT INTO agregados_diarios (ambito, clave, producto, fecha_cne, minimo, mediana, promedio, n) VALUES';
// Solo escribe si algo cambió. IS NOT porque las cifras pueden ser nulas (n = 0).
const COLA_AGREGADO = `ON CONFLICT (ambito, clave, producto, fecha_cne) DO UPDATE SET
  minimo = excluded.minimo, mediana = excluded.mediana, promedio = excluded.promedio, n = excluded.n
  WHERE agregados_diarios.minimo IS NOT excluded.minimo OR agregados_diarios.mediana IS NOT excluded.mediana
    OR agregados_diarios.promedio IS NOT excluded.promedio OR agregados_diarios.n IS NOT excluded.n`;

const PUBLICAR = "UPDATE version_datos SET valor = ?, actualizada = ? WHERE clave = 'publicada'";

export interface Estadistica {
  minimo: number | null;
  mediana: number | null;
  promedio: number | null;
  n: number;
}

/**
 * Cifras de un ámbito en enteros. Promedio redondeado a la mitad hacia arriba, como
 * `CAST(ROUND(AVG()))` de SQLite con precios positivos; mediana con n par como la media
 * redondeada de los dos centrales.
 */
export function estadistica(centavos: number[]): Estadistica {
  const n = centavos.length;
  if (n === 0) return { minimo: null, mediana: null, promedio: null, n: 0 };
  const orden = [...centavos].sort((a, b) => a - b);
  const suma = orden.reduce((a, b) => a + b, 0);
  const mitad = Math.floor(n / 2);
  const mediana =
    n % 2 === 1 ? orden[mitad]! : Math.floor((orden[mitad - 1]! + orden[mitad]! + 1) / 2);
  return { minimo: orden[0]!, mediana, promedio: Math.floor((2 * suma + n) / (2 * n)), n };
}

const SIN_CAMBIO_INGESTA = new Set(['sin-cambio', 'ya-cargada']);

/** ¿Hay que mover `publicada`? Si algún paso cargó, escribió, falló o no dejó resumen. */
export function debePublicar(
  resumenes: ResumenPaso[],
  huboFalla: boolean,
  escritasAgregados: number,
): boolean {
  if (huboFalla || escritasAgregados > 0) return true;
  return resumenes.some(
    (r) =>
      r === null ||
      r.estado === 'cargada' ||
      // La ingesta «sin-cambio» solo anota el intento en `ingestas`: ninguna página cambia.
      (!SIN_CAMBIO_INGESTA.has(String(r.estado)) && Number(r.filasEscritas ?? 0) > 0),
  );
}

async function leerPrecios(base: BaseGeo, pagina: number): Promise<Fila[]> {
  const todas: Fila[] = [];
  let id = -1;
  let producto = '';
  for (;;) {
    const filas = await base.leer(CONSULTAS_AGREGADOS.precios, [id, producto, pagina]);
    todas.push(...filas);
    if (filas.length < pagina) return todas;
    const ultima = filas[filas.length - 1]!;
    id = Number(ultima.place_id);
    producto = String(ultima.producto);
  }
}

const llave = (ambito: string, clave: string, producto: string) => `${ambito}|${clave}|${producto}`;

export async function correrAgregados(e: {
  base: BaseGeo;
  umbrales: UmbralesAgregados;
  ahora: Date;
  /** Resumen JSON de cada paso previo de la corrida; null si el paso no dejó uno legible. */
  resumenes: ResumenPaso[];
  huboFalla: boolean;
  /** Encendido después del primer despliegue: avisa si la versión anterior nunca se purgó. */
  revisarPurga: boolean;
  pagina?: number;
}): Promise<ResumenAgregados> {
  const { base, umbrales: u } = e;
  const resumen: ResumenAgregados = {
    estado: 'sin-cambio',
    fecha: null,
    ambitos: 0,
    filasEstimadas: 0,
    filasEscritas: 0,
    publicada: false,
    motivos: [],
  };

  // El aviso mira la versión que dejó la corrida anterior, antes de moverla.
  const version = new Map(
    (await base.leer(CONSULTAS_AGREGADOS.version, [])).map((f) => [String(f.clave), f]),
  );
  const pub = version.get('publicada');
  const pur = version.get('purgada');
  if (!pub || !pur) throw new Error('La base no tiene la migración 0006 (version_datos).');
  if (
    e.revisarPurga &&
    pub.valor !== pur.valor &&
    e.ahora.getTime() - Date.parse(String(pub.actualizada)) > u.avisoPurgaMin * 60_000
  )
    resumen.motivos.push(
      `La versión publicada el ${String(pub.actualizada)} lleva más de ${u.avisoPurgaMin} minutos sin purgarse: revisa el cron del Worker.`,
    );

  let pendiente = false;
  const [ingesta] = await base.leer(CONSULTAS_AGREGADOS.fecha, []);
  let sentencias: Sentencia[] = [];
  if (!ingesta) {
    resumen.estado = 'sin-fecha';
  } else {
    const fecha = String(ingesta.fecha_cne);
    resumen.fecha = fecha;
    // Una carga posterior a la última publicación: la corrida anterior se cortó después de escribir
    // y antes de publicar. Se publica aunque esta no escriba nada.
    const cargada =
      ingesta.cargada_en === null || ingesta.cargada_en === undefined
        ? null
        : String(ingesta.cargada_en);
    pendiente = cargada !== null && Date.parse(cargada) > Date.parse(String(pub.actualizada));
    // Intento sin cambios (sin-cambio, ya-cargada) con los agregados de la fecha ya escritos: nada
    // que recalcular. Ahorra leer los ~37,000 precios en tres de los cuatro intentos del día.
    const yaEscritos =
      !pendiente &&
      !debePublicar(e.resumenes, e.huboFalla, 0) &&
      (await base.leer(CONSULTAS_AGREGADOS.hayDeLaFecha, [fecha])).length > 0;
    if (yaEscritos) return resumen;
    const precios = await leerPrecios(base, e.pagina ?? PAGINA);

    const grupos = new Map<
      string,
      { ambito: string; clave: string; producto: Producto; c: number[] }
    >();
    const sumar = (ambito: string, clave: string, producto: Producto, c: number) => {
      const k = llave(ambito, clave, producto);
      const g = grupos.get(k) ?? { ambito, clave, producto, c: [] };
      g.c.push(c);
      grupos.set(k, g);
    };
    for (const f of precios) {
      const producto = String(f.producto) as Producto;
      if (!PRODUCTOS.includes(producto)) continue;
      const c = Number(f.centavos);
      sumar('pais', 'MX', producto, c);
      if (f.cve_ent !== null && f.cve_ent !== undefined) {
        sumar('estado', String(f.cve_ent), producto, c);
        if (f.cve_mun !== null && f.cve_mun !== undefined)
          sumar('municipio', `${String(f.cve_ent)}${String(f.cve_mun)}`, producto, c);
      }
    }

    const guardados = new Map(
      (await base.leer(CONSULTAS_AGREGADOS.guardados, [fecha])).map((f) => [
        llave(String(f.ambito), String(f.clave), String(f.producto)),
        f,
      ]),
    );
    const nulo = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    const nuevas = new Map<
      string,
      { ambito: string; clave: string; producto: string; s: Estadistica }
    >();
    for (const [k, g] of grupos) nuevas.set(k, { ...g, s: estadistica(g.c) });
    // Lo guardado que ya no tiene precios válidos queda con n = 0.
    for (const [k, f] of guardados)
      if (!nuevas.has(k))
        nuevas.set(k, {
          ambito: String(f.ambito),
          clave: String(f.clave),
          producto: String(f.producto),
          s: estadistica([]),
        });
    resumen.ambitos = grupos.size;

    for (const [k, x] of nuevas) {
      const f = guardados.get(k);
      if (
        f &&
        nulo(f.minimo) === x.s.minimo &&
        nulo(f.mediana) === x.s.mediana &&
        nulo(f.promedio) === x.s.promedio &&
        Number(f.n) === x.s.n
      )
        continue;
      const params: SQLInputValue[] = [
        x.ambito,
        x.clave,
        x.producto,
        fecha,
        x.s.minimo,
        x.s.mediana,
        x.s.promedio,
        x.s.n,
      ];
      sentencias.push({
        sql: `${CABEZA_AGREGADO} (${params.map(() => '?').join(', ')}) ${COLA_AGREGADO}`,
        params,
        grupo: { cabeza: CABEZA_AGREGADO, cola: COLA_AGREGADO },
        filas: 1, // tabla sin rowid ni índices extra
      });
    }
    resumen.filasEstimadas = sentencias.length;

    // Compuertas antes de escribir. El aviso de purga va aparte: no detiene la escritura.
    const compuertas: string[] = [];
    const enPais = PRODUCTOS.reduce(
      (a, p) => a + (grupos.get(llave('pais', 'MX', p))?.c.length ?? 0),
      0,
    );
    const esperados = Number(ingesta.precios);
    if (enPais < esperados * (1 - u.variacionConteoPct / 100))
      compuertas.push(
        `El país cuenta ${enPais} precios válidos y la ingesta del ${fecha} trajo ${esperados}: la diferencia pasa de ${u.variacionConteoPct}%.`,
      );
    const [hoy] = await base.leer(CONSULTAS.escritasHoy, [e.ahora.toISOString().slice(0, 10)]);
    const yaHoy = Number(hoy?.n ?? 0);
    if (resumen.filasEstimadas + 1 + yaHoy > u.limiteEscriturasDia)
      compuertas.push(
        `Los agregados escribirían ${resumen.filasEstimadas} filas y hoy (UTC) la ingesta ya escribió ${yaHoy}; el límite de escrituras es ${u.limiteEscriturasDia}.`,
      );
    if (compuertas.length > 0) {
      resumen.motivos.push(...compuertas);
      sentencias = [];
      resumen.estado = 'abortada';
    }
  }

  if (sentencias.length > 0) {
    resumen.filasEscritas = await base.escribir(sentencias);
    resumen.estado = 'escrita';
  }
  // El marcador va aparte y al final: solo después de que los datos quedaron escritos.
  if (pendiente || debePublicar(e.resumenes, e.huboFalla, resumen.filasEscritas)) {
    const momento = e.ahora.toISOString();
    await base.escribir([{ sql: PUBLICAR, params: [momento, momento], filas: 1 }]);
    resumen.publicada = true;
  }
  return resumen;
}
