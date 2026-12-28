import { prisma } from '../db.js';
import { safeFetchCheck } from './safeFetch.js';
import { evaluateIncidentTransition, isStatusCodeExpected } from './stats.js';
import { sendIncidentOpenedEmail, sendIncidentResolvedEmail } from './mailer.js';

export const DEGRADED_THRESHOLD_MS = 1000;
const RETENTION_DAYS = 90;
const MAX_MONITORS_PER_CRON_RUN = 25;
const MAX_CONCURRENT_CHECKS = 5;
const CRON_MAX_REQUEST_TIMEOUT_MS = 8_000;
const CRON_TIME_BUDGET_MS = 45_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface RunCheckResult {
  check: {
    id: string;
    checkedAt: Date;
    statusCode: number | null;
    responseTimeMs: number | null;
    isUp: boolean;
    isDegraded: boolean;
    error: string | null;
  };
  monitorStatus: 'up' | 'degraded' | 'down';
}

export interface RunCheckOptions {
  maxTimeoutMs?: number;
  maxRetries?: number;
  claimedAt?: Date;
}

export async function runMonitorCheck(
  monitorId: string,
  options: RunCheckOptions = {}
): Promise<RunCheckResult | null> {
  const monitor = await prisma.monitor.findUnique({
    where: { id: monitorId },
    include: {
      user: { select: { id: true, email: true } },
      incidents: {
        where: { resolvedAt: null },
        orderBy: { startedAt: 'desc' },
        take: 1,
      },
    },
  });

  if (!monitor) return null;

  const method = monitor.method === 'HEAD' ? 'HEAD' : 'GET';
  const configuredRetries = Math.max(0, Math.min(2, monitor.retries));
  const retries =
    options.maxRetries !== undefined
      ? Math.min(configuredRetries, options.maxRetries)
      : configuredRetries;
  const maxAttempts = 1 + retries;
  const timeoutMs = options.maxTimeoutMs
    ? Math.min(monitor.timeoutSeconds * 1000, options.maxTimeoutMs)
    : monitor.timeoutSeconds * 1000;

  let finalStatusCode: number | null = null;
  let finalResponseTimeMs: number | null = null;
  let finalError: string | null = null;
  let isUp = false;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const res = await safeFetchCheck({
      url: monitor.url,
      method,
      timeoutMs,
      followRedirects: monitor.followRedirects,
    });

    finalStatusCode = res.statusCode;
    finalResponseTimeMs = res.statusCode !== null ? res.responseTimeMs : null;

    if (res.error) {
      finalError = res.error;
      isUp = false;
    } else if (
      res.statusCode !== null &&
      isStatusCodeExpected(res.statusCode, monitor.expectedStatusCodes)
    ) {
      finalError = null;
      isUp = true;
      break;
    } else {
      finalError = `Unexpected status code ${res.statusCode ?? 'none'} (expected ${monitor.expectedStatusCodes})`;
      isUp = false;
    }

    if (attempt < maxAttempts - 1) {
      await sleep(300 * (attempt + 1));
    }
  }

  const isDegraded =
    isUp && finalResponseTimeMs !== null && finalResponseTimeMs > DEGRADED_THRESHOLD_MS;
  const monitorStatus: 'up' | 'degraded' | 'down' = !isUp ? 'down' : isDegraded ? 'degraded' : 'up';

  const checkedAt = options.claimedAt ?? new Date();
  const openIncident = monitor.incidents[0] ?? null;
  const transition = evaluateIncidentTransition({
    isUp,
    previousConsecutiveFailures: monitor.consecutiveFailures,
    failureThreshold: monitor.failureThreshold,
    hasOpenIncident: Boolean(openIncident),
  });

  let openedIncident = false;
  let closedIncident = false;

  const createdCheck = await prisma.$transaction(async (tx) => {
    const check = await tx.check.create({
      data: {
        monitorId: monitor.id,
        checkedAt,
        statusCode: finalStatusCode,
        responseTimeMs: finalResponseTimeMs,
        isUp,
        isDegraded,
        error: finalError,
      },
    });

    await tx.monitor.update({
      where: { id: monitor.id },
      data: {
        lastStatus: monitorStatus,
        lastResponseTimeMs: finalResponseTimeMs,
        lastCheckedAt: checkedAt,
        consecutiveFailures: transition.nextConsecutiveFailures,
      },
    });

    if (transition.action === 'open') {
      // Double-check inside the transaction so overlapping requests never open duplicate incidents.
      const stillOpen = await tx.incident.findFirst({
        where: { monitorId: monitor.id, resolvedAt: null },
        select: { id: true },
      });
      if (!stillOpen) {
        await tx.incident.create({
          data: {
            monitorId: monitor.id,
            startedAt: checkedAt,
            initialError: finalError,
          },
        });
        openedIncident = true;
      }
    } else if (transition.action === 'close' && openIncident) {
      await tx.incident.update({
        where: { id: openIncident.id },
        data: { resolvedAt: checkedAt },
      });
      closedIncident = true;
    }

    return check;
  });

  // Await email sends so serverless runtimes do not freeze before SMTP completes.
  if (monitor.alertEnabled && openedIncident) {
    try {
      await sendIncidentOpenedEmail({
        userId: monitor.user.id,
        toEmail: monitor.user.email,
        monitorName: monitor.name,
        monitorUrl: monitor.url,
        error: finalError,
        startedAt: checkedAt,
        monitorId: monitor.id,
      });
    } catch (err) {
      console.error('[PulseCheck] Failed to send incident opened email:', err);
    }
  } else if (monitor.alertEnabled && closedIncident && openIncident) {
    try {
      await sendIncidentResolvedEmail({
        userId: monitor.user.id,
        toEmail: monitor.user.email,
        monitorName: monitor.name,
        monitorUrl: monitor.url,
        startedAt: openIncident.startedAt,
        resolvedAt: checkedAt,
        monitorId: monitor.id,
      });
    } catch (err) {
      console.error('[PulseCheck] Failed to send incident resolved email:', err);
    }
  }

  return {
    check: createdCheck,
    monitorStatus,
  };
}

export interface CronRunSummary {
  checked: number;
  skipped: number;
  errors: number;
  durationMs: number;
  budgetExceeded: boolean;
}

/**
 * Serverless cron runner:
 * - Picks at most 25 due monitors ordered oldest-first (never-checked first).
 * - Atomically claims each monitor (updates lastCheckedAt before checking) so overlapping runs cannot double-check.
 * - Runs up to 5 checks concurrently with an 8s per-request timeout cap.
 * - Stops picking new work after 45s so the function finishes safely under 50s.
 */
export async function runDueChecks(): Promise<CronRunSummary> {
  const startedMs = Date.now();
  const activeMonitors = await prisma.monitor.findMany({
    where: { paused: false },
    orderBy: [{ lastCheckedAt: { sort: 'asc', nulls: 'first' } }],
    take: 200,
    select: { id: true, intervalMinutes: true, lastCheckedAt: true },
  });

  const due = activeMonitors
    .filter((m) => {
      if (!m.lastCheckedAt) return true;
      return startedMs - m.lastCheckedAt.getTime() >= m.intervalMinutes * 60 * 1000;
    })
    .slice(0, MAX_MONITORS_PER_CRON_RUN);

  let checked = 0;
  let skipped = 0;
  let errors = 0;
  let budgetExceeded = false;
  let index = 0;

  const workers = Array.from({ length: Math.min(MAX_CONCURRENT_CHECKS, due.length) }, async () => {
    while (index < due.length) {
      if (Date.now() - startedMs >= CRON_TIME_BUDGET_MS) {
        budgetExceeded = true;
        return;
      }

      const candidate = due[index++];
      const claimTime = new Date();
      const dueBefore = new Date(claimTime.getTime() - candidate.intervalMinutes * 60 * 1000);

      // Atomic claim prevents overlapping cron invocations from double-checking or duplicating incidents.
      const claim = await prisma.monitor.updateMany({
        where: {
          id: candidate.id,
          paused: false,
          OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lte: dueBefore } }],
        },
        data: { lastCheckedAt: claimTime },
      });

      if (claim.count === 0) {
        skipped += 1;
        continue;
      }

      try {
        await runMonitorCheck(candidate.id, {
          maxTimeoutMs: CRON_MAX_REQUEST_TIMEOUT_MS,
          maxRetries: 1,
          claimedAt: claimTime,
        });
        checked += 1;
      } catch (err) {
        errors += 1;
        console.error(`[PulseCheck Cron] Error checking monitor ${candidate.id}:`, err);
      }
    }
  });

  await Promise.all(workers);

  return {
    checked,
    skipped,
    errors,
    durationMs: Date.now() - startedMs,
    budgetExceeded,
  };
}

export async function cleanupOldChecks(): Promise<{
  deletedChecks: number;
  deletedSessions: number;
  deletedRateLimits: number;
}> {
  const checkCutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const rateLimitCutoff = new Date(Date.now() - 60 * 60 * 1000);
  const now = new Date();

  const [checks, sessions, rateLimits] = await Promise.all([
    prisma.check.deleteMany({ where: { checkedAt: { lt: checkCutoff } } }),
    prisma.session.deleteMany({ where: { expiresAt: { lt: now } } }),
    prisma.rateLimit.deleteMany({ where: { windowStart: { lt: rateLimitCutoff } } }),
  ]);

  return {
    deletedChecks: checks.count,
    deletedSessions: sessions.count,
    deletedRateLimits: rateLimits.count,
  };
}
