import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load root .env when present locally (Vercel injects env vars directly into process.env).
dotenv.config({ path: path.resolve(__dirname, '..', '..', '.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z
    .string()
    .trim()
    .min(1, 'DATABASE_URL is required (Neon pooled Postgres connection string).'),
  DIRECT_URL: z
    .string()
    .trim()
    .min(1, 'DIRECT_URL is required (Neon direct Postgres connection string).'),
  SESSION_SECRET: z
    .string()
    .min(32, 'SESSION_SECRET is required and must be at least 32 characters long.'),
  CRON_SECRET: z
    .string()
    .min(32, 'CRON_SECRET is required and must be at least 32 characters long.'),
  APP_URL: z
    .string()
    .trim()
    .url('APP_URL is required and must be a valid URL (e.g. https://your-app.vercel.app).'),
  SMTP_HOST: z.string().trim().optional().default(''),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true'),
  SMTP_USER: z.string().trim().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  MAIL_FROM: z.string().trim().optional().default('PulseCheck Alerts <alerts@pulsecheck.dev>'),
});

function loadEnv() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid or missing environment variables:\n${details}`);
  }

  const data = parsed.data;
  const smtpPort = data.SMTP_PORT;
  const smtpSecure = data.SMTP_SECURE || smtpPort === 465;

  return {
    nodeEnv: data.NODE_ENV,
    isProd: data.NODE_ENV === 'production',
    port: data.PORT,
    databaseUrl: data.DATABASE_URL,
    directUrl: data.DIRECT_URL,
    sessionSecret: data.SESSION_SECRET,
    cronSecret: data.CRON_SECRET,
    appUrl: data.APP_URL.replace(/\/+$/, ''),
    smtpHost: data.SMTP_HOST,
    smtpPort,
    smtpSecure,
    smtpUser: data.SMTP_USER,
    smtpPass: data.SMTP_PASS,
    mailFrom: data.MAIL_FROM,
  };
}

export const env = loadEnv();
