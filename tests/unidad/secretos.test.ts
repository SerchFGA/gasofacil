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
  it('no confunde código normal con un secreto', () => {
    expect(lineaConSecreto('const vapidPublic = env.VAPID_PUBLIC_KEY;')).toBeNull();
    expect(lineaConSecreto('import { firmar } from "./vapid";')).toBeNull();
  });
});
