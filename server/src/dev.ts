import { app } from './app.js';
import { prisma } from './db.js';
import { env } from './env.js';

const server = app.listen(env.port, () => {
  console.log(`[PulseCheck Dev Server] Listening on port ${env.port} (${env.nodeEnv})`);
  if (!env.smtpHost) {
    console.log(
      '[PulseCheck Mailer] No SMTP_HOST configured; alert emails will print to the console in dev.'
    );
  }
});

const shutdown = async () => {
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
};

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
