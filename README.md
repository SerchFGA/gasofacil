# gasofacil.mx

Precios de gasolina y diésel por estación en México, pensado para el celular: dónde cargar
más barato cerca de ti, el historial de cada estación y cómo facturar tu carga.

Datos: archivos públicos diarios de la Comisión Nacional de Energía (CNE). Cada página con
precios cita «Fuente: CNE» y la fecha del dato. Algunos puntos para llegar
(`src/lib/navegacion/puntos.json`) son de © colaboradores de OpenStreetMap, bajo ODbL. Un precio dudoso se muestra con su aviso; no
se corrige ni se esconde.

## Stack

Astro 7 en Cloudflare Workers (`@astrojs/cloudflare` y el CLI `cf`), D1 y R2. La ingesta
diaria corre en GitHub Actions. TypeScript estricto, pnpm.

## Comandos

```bash
pnpm install
pnpm dev          # http://localhost:4321
pnpm check        # lint, tipos, pruebas, build y revisión del build
pnpm test:e2e     # Playwright en móvil claro y oscuro, con axe
pnpm lhci         # Lighthouse CI
pnpm ingesta -- --prices tests/fixtures/prices.xml --places tests/fixtures/places.xml --sqlite .local/ingesta.db
```

Los parámetros técnicos (topes, umbrales de validación, hora de publicación de la CNE) están
en `config/parametros.json`. Las migraciones de D1 están en `migrations/`.
