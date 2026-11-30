import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServerApp } from './server/createApp.ts';
import { closeOraclePool, getOracleStatus, initOraclePool } from './server/db/oracle.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = createServerApp({ isProduction });

  // Attempt non-fatal Oracle AI Database 26ai Free pool initialization
  const oracleReady = await initOraclePool();
  const oracleStatus = getOracleStatus();
  if (oracleReady) {
    console.log(
      `[Ragnos GymOS] Oracle 26ai Thin Mode connected -> ${oracleStatus.user}@${oracleStatus.connectionString}`
    );
  } else {
    console.warn(
      `[Ragnos GymOS] Oracle DB standby (${oracleStatus.lastError || 'not configured'}) — API running in local-store fallback mode.`
    );
  }

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Ragnos GymOS] Server listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = async () => {
    server.close();
    await closeOraclePool();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('[Ragnos GymOS] Fatal server error:', err);
  process.exit(1);
});
