// Ilustraciones de noticias y guías (T-023, RF-018, RF-021).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ETIQUETAS, TEMAS } from '../../src/lib/escenas';

const ESCENA = readFileSync('src/components/ui/Escena.astro', 'utf8');
const temas = (dir: string) =>
  readdirSync(dir).map((f) => /^tema: (.+)$/m.exec(readFileSync(`${dir}/${f}`, 'utf8'))?.[1]);

describe('escenas', () => {
  it('cada tema tiene su etiqueta y su dibujo', () => {
    for (const t of TEMAS) {
      expect(ETIQUETAS[t], t).toBeTruthy();
      expect(ESCENA.includes(`tema === '${t}'`) || ESCENA.includes(`${t}: [`), t).toBe(true);
    }
  });
  it('todas las guías y notas dicen su tema, y las guías no repiten dibujo', () => {
    expect(temas('src/content/noticias')).not.toContain(undefined);
    const guias = temas('src/content/guias');
    expect(guias).not.toContain(undefined);
    expect(new Set(guias).size).toBe(guias.length);
  });
});
