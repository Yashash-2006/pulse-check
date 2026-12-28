import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { env } from '../env.js';
import { cleanupOldChecks, runDueChecks } from '../lib/checker.js';

export const cronRouter = Router();

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Still run a dummy comparison of equal length to avoid obvious length timing leaks.
    crypto.timingSafeEqual(bufA, Buffer.alloc(bufA.length));
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function requireCronSecret(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized.' });
    return;
  }

  const provided = authHeader.slice('Bearer '.length).trim();
  if (!provided || !constantTimeEquals(provided, env.cronSecret)) {
    res.status(401).json({ error: 'Unauthorized.' });
    return;
  }

  next();
}

cronRouter.use(requireCronSecret);

cronRouter.get('/run-checks', async (_req, res, next) => {
  try {
    const summary = await runDueChecks();
    res.json({ ok: true, ...summary });
  } catch (err) {
    next(err);
  }
});

cronRouter.get('/cleanup', async (_req, res, next) => {
  try {
    const summary = await cleanupOldChecks();
    res.json({ ok: true, ...summary });
  } catch (err) {
    next(err);
  }
});
