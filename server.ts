import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServerApp } from './server/createApp.ts';
import { closeOperationsOraclePool } from './server/db/operationsOracle.ts';
import { closeOraclePool, initOraclePool, withConnection } from './server/db/oracle.ts';
import { assertProductionConfiguration } from './server/security/runtimeConfig.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  if (isProduction) assertProductionConfiguration();
  const app = createServerApp({ isProduction });

  // Production starts only after Oracle connections and required schema checks succeed.
  const oracleReady = await initOraclePool();
  if (oracleReady) {
    if (isProduction) {
      try {
        await withConnection(async (conn) => {
          await conn.execute('SELECT inventory_posted, payment_method_id, knet_card_brand FROM receipts WHERE 1 = 0');
          await conn.execute('SELECT id FROM payment_methods WHERE 1 = 0');
          await conn.execute('SELECT role FROM role_permissions WHERE 1 = 0');
          await conn.execute('SELECT event_timestamp, action_name, details FROM staff_activity_logs WHERE 1 = 0');
          await conn.execute('SELECT id FROM locker_assignments WHERE 1 = 0');
          await conn.execute('SELECT size_code FROM lockers WHERE 1 = 0');
          await conn.execute('SELECT size_code, duration_months FROM locker_plans WHERE 1 = 0');
          await conn.execute('SELECT request_key FROM complimentary_grants WHERE 1 = 0');
          await conn.execute('SELECT walk_in_dob, plan_id FROM pt_assignments WHERE 1 = 0');
          await conn.execute('SELECT id FROM member_pt_catalogue WHERE 1 = 0');
          await conn.execute('SELECT transfer_json FROM membership_history WHERE 1 = 0');
          const duplicateGuards = await conn.execute<{ INDEX_NAME: string }>(
            `SELECT index_name FROM all_indexes
              WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND uniqueness = 'UNIQUE' AND status = 'VALID'
                AND index_name IN ('UQ_LOCKER_OCCUPIED_MEMBER', 'UQ_MEMBERS_CIVIL_ID',
                  'UQ_INVENTORY_SKU_NORMALIZED', 'UQ_STAFF_OPEN_SHIFT')`
          );
          if (duplicateGuards.rows?.length !== 4) throw new Error('Missing duplicate guards.');
        });
      } catch {
        throw new Error('Required Oracle schema migrations have not been verified.');
      }
    }
    console.log('[Ragnos GymOS] Oracle connection ready.');
  } else if (isProduction) {
    throw new Error('Oracle is unavailable. Verify production database configuration.');
  } else {
    console.warn('[Ragnos GymOS] Oracle unavailable. The development demo is active.');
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
    await Promise.all([closeOraclePool(), closeOperationsOraclePool()]);
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch(async (err) => {
  console.error('[Ragnos GymOS] Startup failed:', err instanceof Error ? err.message : 'Unknown error');
  await Promise.allSettled([closeOraclePool(), closeOperationsOraclePool()]);
  process.exitCode = 1;
});
