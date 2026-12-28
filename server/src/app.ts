import './env.js';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import { prisma } from './db.js';
import { env } from './env.js';
import { requireSameOrigin } from './middleware/auth.js';
import { authRouter } from './routes/auth.js';
import { cronRouter } from './routes/cron.js';
import { incidentsRouter } from './routes/incidents.js';
import { monitorsRouter } from './routes/monitors.js';
import { publicStatusRouter, statusPagesRouter } from './routes/statusPages.js';

export const app = express();

// Trust Vercel's reverse proxy so req.ip and secure cookies behave accurately.
app.set('trust proxy', 1);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

// Cron endpoints are authenticated via Bearer token (not cookies), so mount before same-origin CSRF check.
app.use('/api/cron', cronRouter);

app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true });
  } catch (err) {
    console.error('[PulseCheck Health] Database check failed:', err);
    res.status(503).json({ ok: false, error: 'Database is currently unavailable.' });
  }
});

// Enforce same-origin checks for all browser-facing API mutations.
app.use('/api', requireSameOrigin);

app.use('/api/auth', authRouter);
app.use('/api/monitors', monitorsRouter);
app.use('/api/incidents', incidentsRouter);
app.use('/api/status-pages', statusPagesRouter);
app.use('/api/public/status', publicStatusRouter);

// Always return JSON for unknown API routes (never HTML).
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Central JSON error handler (never returns HTML error pages or leaks stack traces in production).
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const parseErr = err as { type?: string };
  if (parseErr?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }

  console.error(
    '[PulseCheck Server Error]',
    env.isProd ? (err instanceof Error ? err.message : err) : err
  );
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});

export default app;
