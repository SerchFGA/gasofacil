import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from '@astrojs/cloudflare/entrypoints/server' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'gasofacil',
    compatibilityDate: '2026-12-08',
    compatibilityFlags: ['global_fetch_strictly_public'],
    entrypoint,
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({ id: 'f3f0170b-886b-4048-aa78-d0402a4329c2' }),
    },
    observability: {
      enabled: true,
    },
  },
});
