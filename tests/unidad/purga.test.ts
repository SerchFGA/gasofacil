// T-013 bloque 2 (ADR-15): la purga de la caché por marcador. La ingesta mueve `publicada` en su
// último paso; el cron del Worker purga si difiere de `purgada` y guarda la versión solo si la
// purga respondió bien. La migración 0006 solo agrega la tabla con sus dos filas.
import { describe, expect, it } from 'vitest';
import { purgarSiCambio } from '../../src/lib/purga/purga';
import { aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';
import { d1Binding } from './apoyo/d1-binding';
import { baseHasta } from './apoyo/migraciones';

const MIGRACION = '0006_version_datos.sql';

const version = (db: ReturnType<typeof baseHasta>) =>
  Object.fromEntries(
    (
      db.prepare('SELECT clave, valor FROM version_datos').all() as {
        clave: string;
        valor: string;
      }[]
    ).map((f) => [f.clave, f.valor]),
  );

/** Binding con `run`, que el cron usa para guardar `purgada`. */
function binding(db: ReturnType<typeof baseHasta>) {
  const b = d1Binding(db);
  return {
    ...b,
    prepare: (sql: string) => {
      const s = b.prepare(sql);
      const conRun = (x: typeof s): typeof s & { run(): Promise<unknown> } => ({
        ...x,
        bind: (...p: unknown[]) => conRun(x.bind(...p)),
        run: async () => db.prepare(x.sql).run(...x.params),
      });
      return conRun(s);
    },
  };
}

describe('migración 0006 (versión de los datos)', () => {
  it('deja las dos filas con el mismo valor: sin purga al desplegar', () => {
    const db = baseHasta(MIGRACION);
    const v = version(db);
    expect(Object.keys(v).sort()).toEqual(['publicada', 'purgada']);
    expect(v.publicada).toBe(v.purgada);
  });

  it('no acepta otra clave', () => {
    const db = baseHasta(MIGRACION);
    expect(() =>
      db.exec("INSERT INTO version_datos (clave, valor, actualizada) VALUES ('otra', 'x', 'x')"),
    ).toThrow();
  });

  it('no agrega índices ni toca otras tablas', () => {
    const antes = baseHasta('0005_indices_sitio.sql');
    const despues = baseHasta(MIGRACION);
    const esquema = (db: typeof antes) =>
      (
        db
          .prepare(
            "SELECT type, name FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name",
          )
          .all() as { type: string; name: string }[]
      ).map((f) => `${f.type}:${f.name}`);
    const nuevos = esquema(despues).filter((x) => !esquema(antes).includes(x));
    expect(nuevos).toEqual(['table:version_datos']);
  });

  it('repetir las migraciones no duplica ni cambia las filas', () => {
    const db = baseHasta(MIGRACION);
    db.exec("UPDATE version_datos SET valor = 'v2' WHERE clave = 'publicada'");
    aplicarMigraciones(db, 'migrations');
    expect(version(db).publicada).toBe('v2');
  });
});

describe('purgarSiCambio (cron del Worker)', () => {
  const ahora = new Date('2026-12-25T00:45:00Z');

  it('sin cambio no purga ni escribe', async () => {
    const db = baseHasta(MIGRACION);
    let purgas = 0;
    const r = await purgarSiCambio(
      binding(db) as never,
      async () => {
        purgas++;
        return { success: true };
      },
      ahora,
    );
    expect(r).toBe('sin-cambio');
    expect(purgas).toBe(0);
  });

  it('con versión nueva purga la etiqueta datos y guarda la versión que leyó', async () => {
    const db = baseHasta(MIGRACION);
    db.exec("UPDATE version_datos SET valor = '2026-12-25T00:31:00Z' WHERE clave = 'publicada'");
    const etiquetas: string[][] = [];
    const r = await purgarSiCambio(
      binding(db) as never,
      async (o) => {
        etiquetas.push(o.tags);
        return { success: true };
      },
      ahora,
    );
    expect(r).toBe('purgada');
    expect(etiquetas).toEqual([['datos']]);
    expect(version(db).purgada).toBe('2026-12-25T00:31:00Z');
    // El siguiente tick ya no purga.
    expect(await purgarSiCambio(binding(db) as never, async () => ({ success: true }), ahora)).toBe(
      'sin-cambio',
    );
  });

  it('si la purga falla no guarda la versión: el siguiente tick reintenta', async () => {
    const db = baseHasta(MIGRACION);
    db.exec("UPDATE version_datos SET valor = 'v2' WHERE clave = 'publicada'");
    expect(
      await purgarSiCambio(binding(db) as never, async () => ({ success: false }), ahora),
    ).toBe('purga-rechazada');
    expect(version(db).purgada).toBe('inicial');
    await expect(
      purgarSiCambio(binding(db) as never, async () => Promise.reject(new Error('red')), ahora),
    ).resolves.toBe('error');
    expect(version(db).purgada).toBe('inicial');
  });

  it('si la versión cambia durante la purga guarda la que leyó, no la nueva', async () => {
    const db = baseHasta(MIGRACION);
    db.exec("UPDATE version_datos SET valor = 'v2' WHERE clave = 'publicada'");
    const r = await purgarSiCambio(
      binding(db) as never,
      async () => {
        db.exec("UPDATE version_datos SET valor = 'v3' WHERE clave = 'publicada'");
        return { success: true };
      },
      ahora,
    );
    expect(r).toBe('purgada');
    expect(version(db).purgada).toBe('v2');
  });

  it('sin la tabla (0006 sin aplicar) no purga y no lanza', async () => {
    const db = baseHasta('0005_indices_sitio.sql');
    let purgas = 0;
    const r = await purgarSiCambio(
      binding(db) as never,
      async () => {
        purgas++;
        return { success: true };
      },
      ahora,
    );
    expect(r).toBe('error');
    expect(purgas).toBe(0);
  });

  it('solo lee version_datos, nunca estaciones (RN-03)', async () => {
    const db = baseHasta(MIGRACION);
    const b = binding(db);
    await purgarSiCambio(b as never, async () => ({ success: true }), ahora);
    expect(b.consultas.every((c) => /version_datos/.test(c) && !/estaciones/.test(c))).toBe(true);
  });
});
