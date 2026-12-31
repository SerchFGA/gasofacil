// T-013 (ADR-15): `cache.purge` llamado desde `scheduled` responde `success` y no borra nada
// (medido el 2026-12-28 UTC con un Worker de prueba); desde `fetch` sí borra. El cron tiene que
// purgar llamándose a sí mismo, y nadie de fuera debe poder disparar esa purga.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { baseHasta } from './apoyo/migraciones';
import { d1Binding } from './apoyo/d1-binding';

const estado = vi.hoisted(() => ({
  enFetch: false,
  exito: true,
  purgas: [] as { tags: string[]; enFetch: boolean }[],
  paginas: 0,
}));
vi.mock('cloudflare:workers', () => ({
  cache: {
    purge: async (o: { tags: string[] }) => {
      estado.purgas.push({ tags: o.tags, enFetch: estado.enFetch });
      return { success: estado.exito, errors: [] };
    },
  },
}));
vi.mock('@astrojs/cloudflare/entrypoints/server', () => ({
  default: {
    fetch: async () => {
      estado.paginas++;
      return new Response('página');
    },
  },
}));

const { default: worker } = await import('../../src/worker');

function preparar(extra: { VAPID_PRIVADA?: string } = {}) {
  const db = baseHasta('0006_version_datos.sql');
  db.exec("UPDATE version_datos SET valor = 'v2' WHERE clave = 'publicada'");
  const b = d1Binding(db);
  const DB = {
    prepare: (sql: string) => {
      const s = b.prepare(sql);
      return {
        all: () => s.all(),
        bind: (...p: string[]) => ({ run: async () => db.prepare(sql).run(...p) }),
      };
    },
  };
  const pedir = async (request: Request, props: unknown) => {
    estado.enFetch = true;
    try {
      return await worker.fetch(request, { DB } as never, { props } as never);
    } finally {
      estado.enFetch = false;
    }
  };
  // `ctx.exports.default` como lo da Cloudflare: una función que recibe `props` y da un `fetch`.
  const ctx = {
    exports: {
      default: ({ props }: { props: unknown }) => ({
        fetch: (url: string, init?: RequestInit) => pedir(new Request(url, init), props),
      }),
    },
  };
  const purgada = () =>
    (
      db.prepare("SELECT valor FROM version_datos WHERE clave = 'purgada'").get() as {
        valor: string;
      }
    ).valor;
  return {
    pedir,
    purgada,
    cron: () => worker.scheduled({} as never, { DB, ...extra } as never, ctx as never),
  };
}

describe('Worker: la purga del cron', () => {
  beforeEach(() => {
    Object.assign(estado, { enFetch: false, exito: true, purgas: [], paginas: 0 });
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  it('purga dentro de una petición, no desde scheduled, y guarda la versión', async () => {
    const w = preparar();
    await w.cron();
    expect(estado.purgas).toEqual([{ tags: ['datos'], enFetch: true }]);
    expect(estado.paginas).toBe(0);
    expect(w.purgada()).toBe('v2');
  });

  it('si la purga responde mal no guarda la versión: el siguiente tick reintenta', async () => {
    const w = preparar();
    estado.exito = false;
    await w.cron();
    expect(w.purgada()).toBe('inicial');
    estado.exito = true;
    await w.cron();
    expect(w.purgada()).toBe('v2');
  });

  it('la respuesta de la purga pide que no se guarde en caché', async () => {
    const w = preparar();
    const r = await w.pedir(new Request('https://interno/', { method: 'POST' }), {
      etiquetasPurga: ['datos'],
    });
    expect(r.headers.get('Cache-Control')).toBe('no-store');
  });

  it('una visita nunca purga, aunque imite la petición interna', async () => {
    const w = preparar();
    const deVisita = [undefined, {}];
    for (const props of deVisita) {
      const r = await w.pedir(
        new Request('https://interno/?etiquetasPurga=datos', {
          method: 'POST',
          headers: { etiquetasPurga: 'datos' },
          body: JSON.stringify({ etiquetasPurga: ['datos'] }),
        }),
        props,
      );
      expect(await r.text()).toBe('página');
    }
    expect(estado.purgas).toEqual([]);
    expect(estado.paginas).toBe(deVisita.length);
  });
});

describe('Worker: los avisos tras la purga (T-015)', () => {
  it('si las alertas fallan, la purga queda hecha y el registro solo lleva conteos', async () => {
    Object.assign(estado, { enFetch: false, exito: true, purgas: [], paginas: 0 });
    const registro = vi.spyOn(console, 'log').mockImplementation(() => {});
    const w = preparar({ VAPID_PRIVADA: 'no es una llave' });
    await expect(w.cron()).resolves.toBeUndefined();
    expect(w.purgada()).toBe('v2');
    const lineas = registro.mock.calls.map((c) => c.join(' '));
    expect(lineas[0]).toBe('purga purgada');
    expect(lineas[1]).toMatch(/^alertas .*"estado":"error"/);
    expect(lineas.join()).not.toMatch(/https?:|llave/);
    registro.mockRestore();
  });
});
