import { describe, expect, it } from 'vitest';
import { carrilDe, coincide, parsearNameStatus } from '../../scripts/guarda-carril.mjs';
import config from '../../carriles.json' with { type: 'json' };

const m = (ruta: string) => ({ estado: 'M', rutas: [ruta] });
const a = (ruta: string) => ({ estado: 'A', rutas: [ruta] });

describe('coincide', () => {
  it('** cruza carpetas y * no', () => {
    expect(coincide('src/content/facturacion/g500.mdx', 'src/content/**')).toBe(true);
    expect(coincide('src/contentx/a.md', 'src/content/**')).toBe(false);
    expect(coincide('PROGRESO.md', 'PROGRESO.md')).toBe(true);
    expect(coincide('docs/PROGRESO.md', 'PROGRESO.md')).toBe(false);
    expect(coincide('a/b.ts', 'a/*.ts')).toBe(true);
    expect(coincide('a/c/b.ts', 'a/*.ts')).toBe(false);
  });
});

describe('carrilDe', () => {
  it('contenido, estilos, ui y bitácora son verdes', () => {
    expect(
      carrilDe(
        [m('src/content/facturacion/g500.mdx'), m('src/styles/tokens.css'), m('PROGRESO.md')],
        config,
      ),
    ).toBe('verde');
    expect(carrilDe([m('src/components/ui/PrecioTarjeta.astro')], config)).toBe('verde');
  });

  it('páginas, componentes, scripts, configuración y pruebas son verdes', () => {
    for (const ruta of [
      'src/pages/index.astro',
      'src/components/islas/Calculadora.astro',
      'src/lib/seo/jsonld.ts',
      'astro.config.mjs',
      'tests/unidad/ingesta.test.ts',
    ]) {
      expect(carrilDe([m(ruta)], config), ruta).toBe('verde');
    }
    expect(carrilDe([a('tests/unidad/nuevo.test.ts')], config)).toBe('verde');
  });

  it('la guarda, sus reglas, CI y .claude son siempre rojos', () => {
    for (const ruta of [
      'carriles.json',
      'scripts/guarda-carril.mjs',
      '.github/workflows/ci.yml',
      '.claude/settings.json',
      'CLAUDE.md',
      'migrations/0002_x.sql',
      'public/_headers',
      'src/lib/seo/cabeceras.ts',
      'public/ads.txt',
      'public/favoritos/sw.js',
      'src/pages/privacidad/index.astro',
      'src/components/anuncios/EspacioAnuncio.astro',
      'cloudflare.config.ts',
      'scripts/ingesta/aplicar-d1.ts',
      '.githooks/pre-commit',
      'tools/check-staged.mjs',
      'src/pages/api/alertas.ts',
      'src/lib/push/vapid.ts',
      'scripts/ingesta/ingesta.ts',
      'scripts/ingesta/db-d1.ts',
      'planeacion/00-fundamentos.md',
      'package.json',
      'pnpm-lock.yaml',
      'eslint.config.js',
      'tools/check-dist.mjs',
      'src/components/islas/Cerca.astro',
      'src/components/islas/Alertas.astro',
    ]) {
      expect(carrilDe([m(ruta)], config), ruta).toBe('rojo');
    }
  });

  // T-008: la geografía escribe en la D1 de producción y config/ mueve sus frenos.
  it('la geografía y la configuración de producción son rojas', () => {
    for (const ruta of [
      'scripts/geografia/main.ts',
      'scripts/geografia/asignar.ts',
      'config/parametros.json',
      'config/geografia.json',
      // PR B: el directorio también arma el SQL que se escribe en producción.
      'scripts/directorio/main.ts',
      'scripts/directorio/asignar.ts',
      'scripts/marcas/generar.ts',
      'config/directorio.json',
    ]) {
      expect(carrilDe([m(ruta)], config), ruta).toBe('rojo');
    }
  });

  it('un solo archivo rojo vuelve rojo todo el diff', () => {
    expect(carrilDe([m('src/content/a.mdx'), m('migrations/0002_x.sql')], config)).toBe('rojo');
  });

  it('un renombre cuenta las dos rutas', () => {
    expect(
      carrilDe([{ estado: 'R100', rutas: ['migrations/0002_x.sql', 'src/content/a.sql'] }], config),
    ).toBe('rojo');
  });

  it('un diff vacío o una configuración ilegible es rojo', () => {
    expect(carrilDe([], config)).toBe('rojo');
    expect(carrilDe([m('PROGRESO.md')], null)).toBe('rojo');
  });
});

describe('parsearNameStatus', () => {
  it('lee la salida real de git diff --name-status -z, también con rutas no ASCII', () => {
    const z = ['M', 'CLAUDE.md', 'A', 'migrations/0002_año.sql', 'R087', 'a.md', 'b.md', ''].join(
      '\0',
    );
    expect(parsearNameStatus(z)).toEqual([
      { estado: 'M', rutas: ['CLAUDE.md'] },
      { estado: 'A', rutas: ['migrations/0002_año.sql'] },
      { estado: 'R087', rutas: ['a.md', 'b.md'] },
    ]);
    expect(carrilDe(parsearNameStatus(z), config)).toBe('rojo');
    expect(carrilDe(parsearNameStatus('M\0src/content/a.mdx\0'), config)).toBe('verde');
  });

  it('rechaza una ruta citada por git (sin -z) en lugar de dejarla pasar', () => {
    expect(() => parsearNameStatus('M\t"migrations/0002_a\\303\\261o.sql"\n')).toThrow();
  });

  it('una entrada sin rutas vuelve rojo el carril', () => {
    expect(carrilDe([{ estado: 'M', rutas: [] }], config)).toBe('rojo');
  });

  it('lee también la salida con tabuladores (uso manual)', () => {
    expect(parsearNameStatus('M\tPROGRESO.md\nA\ttests/x.test.ts\nR087\ta.md\tb.md\n')).toEqual([
      { estado: 'M', rutas: ['PROGRESO.md'] },
      { estado: 'A', rutas: ['tests/x.test.ts'] },
      { estado: 'R087', rutas: ['a.md', 'b.md'] },
    ]);
  });
});

describe('mayúsculas y carpetas', () => {
  it('los globs no distinguen mayúsculas (Windows y macOS)', () => {
    expect(carrilDe([m('Migrations/0002.sql')], config)).toBe('rojo');
    expect(carrilDe([m('src/components/islas/cerca.ts')], config)).toBe('rojo');
  });
  it('las islas de ubicación y alertas son rojas también como carpeta', () => {
    expect(carrilDe([m('src/components/islas/Cerca/index.tsx')], config)).toBe('rojo');
    expect(carrilDe([m('src/components/islas/Alertas/Lista.astro')], config)).toBe('rojo');
  });
  it('un renombre con una sola ruta se rechaza', () => {
    expect(() => parsearNameStatus('R100\0src/content/a.mdx\0')).toThrow();
  });
});
