import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// public/robots.txt: los rastreadores de IA no piden direcciones con parámetros (hacían miles de
// 301), y los buscadores sí, para que vean el `noindex` de las vistas filtradas (RF-009, RN-05).
const texto = readFileSync('public/robots.txt', 'utf8');

/** Reglas `Disallow` del grupo de un agente, o las de `*` si no tiene grupo propio (RFC 9309). */
function prohibidas(agente: string): string[] {
  const grupos: { agentes: string[]; reglas: string[] }[] = [];
  let enAgentes = false;
  for (const cruda of texto.split(/\r?\n/)) {
    const m = cruda.replace(/#.*/, '').match(/^\s*(user-agent|disallow|allow)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const [, campo, valor] = m as unknown as [string, string, string];
    if (campo.toLowerCase() === 'user-agent') {
      if (!enAgentes) grupos.push({ agentes: [], reglas: [] });
      grupos.at(-1)!.agentes.push(valor.toLowerCase());
      enAgentes = true;
    } else {
      enAgentes = false;
      if (campo.toLowerCase() === 'disallow' && valor) grupos.at(-1)!.reglas.push(valor);
    }
  }
  const de = (a: string) => grupos.filter((g) => g.agentes.includes(a)).flatMap((g) => g.reglas);
  const propias = de(agente.toLowerCase());
  return propias.length ? propias : de('*');
}

const puede = (agente: string, ruta: string) =>
  !prohibidas(agente).some((regla) =>
    new RegExp(
      '^' +
        regla
          .split('*')
          .map((p) => p.replace(/[.?+^${}()|[\]\\]/g, '\\$&'))
          .join('.*'),
    ).test(ruta),
  );

const MUNICIPIO = '/gasolineras/michoacan/periban/';

describe('robots.txt', () => {
  it.each(['GPTBot', 'ClaudeBot'])('%s lee las páginas limpias, no las de parámetros', (bot) => {
    for (const ruta of ['/', MUNICIPIO, '/sitemap.xml', '/guias/'])
      expect(puede(bot, ruta)).toBe(true);
    for (const q of ['?producto=premium', '?orden=nombre&producto=diesel', '?x=1'])
      expect(puede(bot, MUNICIPIO + q)).toBe(false);
  });

  it.each(['Googlebot', 'bingbot', 'Mediapartners-Google', 'OAI-SearchBot'])(
    '%s sí lee las de parámetros, para ver su noindex',
    (bot) => {
      expect(puede(bot, MUNICIPIO)).toBe(true);
      expect(puede(bot, `${MUNICIPIO}?producto=premium`)).toBe(true);
    },
  );

  it.each(['GPTBot', 'ClaudeBot', 'Googlebot'])('%s no entra a la API', (bot) => {
    expect(puede(bot, '/api/alertas')).toBe(false);
  });
});
