import { defineConfig } from '@playwright/test';

/** Needs a built app (npm run build) and a PostgreSQL database in DATABASE_URL. */
export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://localhost:3200', channel: process.env.PW_CHANNEL },
  webServer: {
    command: 'node server/dist/index.js',
    url: 'http://localhost:3200/api/health',
    env: {
      DATABASE_URL: process.env.E2E_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5433/cityreq_e2e',
      SEED_DEMO: 'true',
      PORT: '3200',
    },
  },
});
