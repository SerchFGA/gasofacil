// Opciones de la línea de comandos de la ingesta. Todo lo que no se entiende se rechaza: una
// opción ignorada en silencio (como `--fecha=...`) cargaría un día con otra fecha.

export interface Opciones {
  sqlite?: string;
  crudo?: string;
  prices?: string;
  places?: string;
  fecha?: string;
  huella: boolean;
  descargar: boolean;
  d1: boolean;
}

const CON_VALOR = ['--sqlite', '--crudo', '--prices', '--places', '--fecha'] as const;
const BANDERAS = ['--huella', '--descargar', '--d1'] as const;

/** ¿`AAAA-MM-DD` es un día que existe en el calendario? */
export function esFechaValida(fecha: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === fecha;
}

export function leerOpciones(args: readonly string[]): Opciones {
  const o: Opciones = { huella: false, descargar: false, d1: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--') continue; // separador que algunos gestores pasan tal cual
    if (a.startsWith('--') && a.includes('=')) {
      throw new Error(`Usa «${a.split('=')[0]} valor», no «${a}»: la forma con = no se acepta.`);
    }
    if ((CON_VALOR as readonly string[]).includes(a)) {
      const v = args[i + 1];
      if (v === undefined || v.startsWith('--')) throw new Error(`Falta el valor de ${a}.`);
      o[a.slice(2) as (typeof CON_VALOR)[number] extends `--${infer K}` ? K : never] = v;
      i++;
    } else if ((BANDERAS as readonly string[]).includes(a)) {
      o[a.slice(2) as 'huella' | 'descargar' | 'd1'] = true;
    } else {
      throw new Error(`Opción desconocida: ${a}`);
    }
  }
  if (o.fecha !== undefined && !esFechaValida(o.fecha)) {
    throw new Error(`Fecha inválida: «${o.fecha}». Usa AAAA-MM-DD con un día que exista.`);
  }
  return o;
}
