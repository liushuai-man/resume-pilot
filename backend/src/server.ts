import './load-root-env';
import { readFileSync } from 'node:fs';
import { startJobWorker } from './services/job-worker.service';
import { app } from './app';
import { env } from './config/env';
import { prisma } from './database/prisma';
import { createClient } from 'redis';

const redisClient = createClient({ url: env.REDIS_URL });

async function startServer() {
  try {
    await prisma.$connect();
    console.log('✅ PostgreSQL run successful');

    await redisClient.connect();
    await redisClient.ping();
    console.log('✅ Redis run successful');

    const slot = process.env.DEPLOY_SLOT;
    const stopWorker = startJobWorker(() =>
      !slot || readFileSync('/run/release/worker', 'utf8').trim() === slot
    );
    const server = app.listen(env.PORT, () => {
      console.log(`🚀 Server running on http://localhost:${env.PORT}`);
      console.log(`🌍 Environment: ${env.NODE_ENV}`);
    });
    // Compose bounds shutdown. Keep database connections until SSE and jobs finish.
    process.once('SIGTERM', async () => {
      await Promise.all([
        stopWorker(),
        new Promise<void>((resolve) => server.close(() => resolve())),
      ]);
      await Promise.all([redisClient.quit(), prisma.$disconnect()]);
      process.exit(0);
    });
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

startServer();
