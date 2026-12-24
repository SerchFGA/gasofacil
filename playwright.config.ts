import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://localhost:4321', locale: 'es-MX', timezoneId: 'America/Mexico_City' },
  projects: [
    { name: 'movil', use: { ...devices['Pixel 7'] } },
    { name: 'movil-oscuro', use: { ...devices['Pixel 7'], colorScheme: 'dark' } },
  ],
  // La D1 local se siembra con datos inventados (tests/fixtures/sitio/semilla.sql), nunca la remota.
  webServer: {
    command: 'pnpm sembrar && pnpm build && pnpm preview',
    url: 'http://localhost:4321',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
