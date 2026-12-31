import { describe, expect, it } from 'vitest';
import { esArchivoDeSecretos, lineaConSecreto } from '../../tools/secretos.mjs';

describe('esArchivoDeSecretos', () => {
  it('frena archivos de entorno, llaves y cualquier archivo de llaves VAPID', () => {
    for (const ruta of [
      '.env',
      '.ENV',
      '.env.production',
      '.dev.vars',
      'certs/servidor.pem',
      'vapid-private-key',
      'vapid_private.js',
      'config/vapid-keys.ts',
      'vapid.keys',
      'vapid-llave.yaml',
      'secretos/vapid.json',
    ]) {
      expect(esArchivoDeSecretos(ruta), ruta).toBe(true);
    }
  });
  it('deja pasar el código de push y los ejemplos', () => {
    for (const ruta of ['src/lib/push/vapid.ts', 'tests/unidad/vapid.test.ts', '.env.example']) {
      expect(esArchivoDeSecretos(ruta), ruta).toBe(false);
    }
  });
});

describe('lineaConSecreto', () => {
  it('detecta llaves escritas en el contenido', () => {
    expect(lineaConSecreto('VAPID_PRIVATE_KEY=' + 'a'.repeat(43))).toBeTruthy();
    expect(lineaConSecreto(`const vapidPrivate = "${'b'.repeat(43)}";`)).toBeTruthy();
    expect(lineaConSecreto(`"privateKey": "${'c'.repeat(43)}"`)).toBeTruthy();
    // Se arma en partes para que el freno de commit no tome la prueba por una llave real.
    expect(lineaConSecreto(['-----BEGIN EC', 'PRIVATE KEY-----'].join(' '))).toBeTruthy();
  });
  it('detecta una llave VAPID suelta, sin nombre que la delate', () => {
    // 43 caracteres: lo que mide la parte privada. Se arma aquí para no escribir ninguna.
    const suelta = 'aB3-'.repeat(10) + 'xY7';
    for (const l of [`"d":"${suelta}"`, suelta, `X=${suelta}`, `const a = '${suelta}';`])
      expect(lineaConSecreto(l), l).not.toBeNull();
    // La pública mide 87 y sí se publica; una ruta o un nombre largo no son una llave.
    for (const l of [
      suelta + suelta + 'A',
      `/_astro/${'a'.repeat(43)}.js`,
      'a-b_'.repeat(10) + 'abc',
    ])
      expect(lineaConSecreto(l), l).toBeNull();
  });

  it('todo lo que no es código dentro de una carpeta vapid es secreto', () => {
    expect(esArchivoDeSecretos('vapid/par.json')).toBe(true);
    expect(esArchivoDeSecretos('tools/vapid/clave.ts')).toBe(false);
    expect(esArchivoDeSecretos('tools/vapid-clave.mjs')).toBe(true);
  });

  it('no confunde código normal con un secreto', () => {
    expect(lineaConSecreto('const vapidPublic = env.VAPID_PUBLIC_KEY;')).toBeNull();
    expect(lineaConSecreto('import { firmar } from "./vapid";')).toBeNull();
  });
});
