import { describe, expect, it } from 'vitest';
import { canonicalDe } from '../../src/lib/seo/canonical';

describe('canonicalDe', () => {
  const sitio = 'https://gasofacil.mx';
  it('agrega la barra final y quita parámetros', () => {
    expect(canonicalDe('/gasolineras/jalisco?orden=precio#x', sitio)).toBe(
      'https://gasofacil.mx/gasolineras/jalisco/',
    );
  });
  it('respeta archivos con extensión', () => {
    expect(canonicalDe('/sitemap.xml', sitio)).toBe('https://gasofacil.mx/sitemap.xml');
  });
  it('la raíz queda con una sola barra', () => {
    expect(canonicalDe('/', sitio)).toBe('https://gasofacil.mx/');
  });
});
