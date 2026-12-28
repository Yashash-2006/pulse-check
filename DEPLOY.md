# Deploy PulseCheck to Vercel (Free Hobby Plan)

Follow these click-by-click steps to deploy PulseCheck as **one Vercel project** (React static frontend + Express serverless API under `/api`) backed by **Neon Postgres** (free tier) and **GitHub Actions** cron checks every 5 minutes.

---

## Step 1: Create a Neon Postgres Database

1. Go to [https://neon.tech](https://neon.tech) and sign in (free tier).
2. Click **New Project**.
   - Name: `pulsecheck`
   - Postgres version: **16** (or latest default)
   - Region: pick the closest region to your Vercel region (e.g., **US East (Ohio)** / `aws-us-east-1`).
3. Click **Create project**.
4. On the project Dashboard, open **Connection Details**:
   - **Pooled connection** (toggle **Connection pooling ON**): hostname includes `-pooler`. Copy this — this is your **`DATABASE_URL`**.
   - **Direct connection** (toggle **Connection pooling OFF**): hostname does **not** include `-pooler`. Copy this — this is your **`DIRECT_URL`**.
   - Both strings should end with `?sslmode=require`.

---

## Step 2: Generate Secrets

Run this twice in your terminal (PowerShell or bash) to generate two independent 64-character hex secrets:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

- Save the first output as **`SESSION_SECRET`**.
- Save the second output as **`CRON_SECRET`**.

---

## Step 3: Push the Repository to GitHub

Make sure `.env` and `.vercel` are **not** committed (both are in `.gitignore`):

```bash
git status
git add .
git commit -m "chore: prepare Vercel and Neon Postgres deployment"
git push origin main
```

---

## Step 4: Import the Project in Vercel

1. Go to [https://vercel.com/dashboard](https://vercel.com/dashboard) and click **Add New → Project**.
2. Import your `pulsecheck` GitHub repository.
3. Configure the project:
   - **Framework Preset:** `Other`
   - **Root Directory:** `.` (leave as the repo root — do **not** pick `client` or `server`)
   - **Build Command:** leave default (automatically read from `vercel.json`: `npm run vercel-build`)
   - **Output Directory:** leave default (`client/dist` from `vercel.json`)
   - **Install Command:** leave default (`npm ci` from `vercel.json`)
4. Expand **Environment Variables** and add these for **both Production and Preview**:

| Name | Value | Where to get it |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql://...@...-pooler.../neondb?sslmode=require` | Neon → Pooled connection string |
| `DIRECT_URL` | `postgresql://...@.../neondb?sslmode=require` | Neon → Direct connection string |
| `SESSION_SECRET` | *(32+ random chars)* | Generated in Step 2 |
| `CRON_SECRET` | *(32+ random chars)* | Generated in Step 2 |
| `APP_URL` | `https://your-project.vercel.app` | Your Vercel domain (update after first deploy if needed) |
| `SMTP_HOST` | *(optional, e.g. `smtp.resend.com`)* | Resend, Gmail SMTP, or Brevo |
| `SMTP_PORT` | `587` | From SMTP provider (`465` for implicit TLS) |
| `SMTP_USER` | *(optional)* | From SMTP provider (e.g. `resend`) |
| `SMTP_PASS` | *(optional)* | SMTP password or API key |
| `MAIL_FROM` | `"PulseCheck Alerts <alerts@your-domain.com>"` | Verified sender address |

5. Click **Deploy**.
   - During the build, Vercel automatically runs:
     `prisma generate && prisma migrate deploy && build server && build client`.
6. Once deployed, copy your live HTTPS URL (e.g. `https://pulsecheck-xyz.vercel.app`). If it differs from the `APP_URL` you entered, update `APP_URL` in **Settings → Environment Variables** and trigger **Redeploy**.

---

## Step 5: Seed the Production Database (One Time)

Run the seed script once from your local machine pointing at your Neon connection strings:

**PowerShell:**
```powershell
$env:DATABASE_URL="YOUR_NEON_POOLED_URL"
$env:DIRECT_URL="YOUR_NEON_DIRECT_URL"
$env:SESSION_SECRET="YOUR_SESSION_SECRET"
$env:CRON_SECRET="YOUR_CRON_SECRET"
$env:APP_URL="https://your-project.vercel.app"
npm run seed
```

**macOS / Linux:**
```bash
DATABASE_URL="YOUR_NEON_POOLED_URL" \
DIRECT_URL="YOUR_NEON_DIRECT_URL" \
SESSION_SECRET="YOUR_SESSION_SECRET" \
CRON_SECRET="YOUR_CRON_SECRET" \
APP_URL="https://your-project.vercel.app" \
npm run seed
```

Expected output: creates `demo@pulsecheck.dev` / `Demo12345!`, 4 demo monitors, 30 days of check history, 1 open incident, and the public status page at `/status/demo`.

---

## Step 6: Enable Scheduled Checks via GitHub Actions

Vercel's free Hobby plan allows one daily cron (`/api/cron/cleanup`, already configured in `vercel.json`). The 5-minute monitor check runs via `.github/workflows/run-checks.yml`.

1. Open your GitHub repository → **Settings → Secrets and variables → Actions**.
2. Click **New repository secret** and add:
   - **`APP_URL`** = `https://your-project.vercel.app` (exact live URL, no trailing slash)
   - **`CRON_SECRET`** = the exact same value you added in Vercel
3. Go to the **Actions** tab, enable workflows if prompted, click **Run PulseCheck Monitors**, and click **Run workflow** to trigger your first check manually.
4. Confirm the step finishes green and prints `{"ok":true,"checked":...}`.

---

## Step 7: Final Live Checklist

Run through these checks on your live URL:

- [ ] `https://your-project.vercel.app/api/health` returns `{"ok":true}`
- [ ] Opening `https://your-project.vercel.app/status/demo` works without login and refreshing does **not** 404
- [ ] Signing in as `demo@pulsecheck.dev` / `Demo12345!` loads `/app`, and refreshing `/app` does **not** 404
- [ ] Adding a monitor for `https://example.com` runs immediately and shows **Up**
- [ ] Adding `http://169.254.169.254` or `http://localhost:3000` is rejected with a clear `400` error
- [ ] Calling `/api/cron/run-checks` **without** the Bearer header returns `401` JSON
- [ ] Calling `/api/cron/run-checks` **with** `Authorization: Bearer <CRON_SECRET>` returns `200 {"ok":true,...}`
- [ ] Session cookie in browser DevTools has `HttpOnly`, `SameSite=Lax`, and `Secure` checked

---

## Common Errors and Fixes

| Error | Cause | Fix |
| --- | --- | --- |
| **404 on page refresh** (`/app`, `/status/demo`) | SPA fallback rewrite missing or ordered wrong | Keep the `rewrites` in `vercel.json`: `/api/(.*)` → `/api/index` first, then `/(.*)` → `/index.html`. |
| **Prisma Client not generated** | `prisma generate` did not run or binary target mismatch | Confirm `postinstall` and `vercel-build` run `prisma generate --schema=server/prisma/schema.prisma`, and `binaryTargets = ["native", "rhel-openssl-3.0.x"]` is set in `server/prisma/schema.prisma`. |
| **Cannot find module** (e.g. `ERR_MODULE_NOT_FOUND` on Linux) | Import casing mismatch or missing `.js` extension under NodeNext ESM | Run `npm run check:cases` and ensure all relative server imports use `.js` extensions matching exact file casing. |
| **FUNCTION_INVOCATION_FAILED** | Missing env var at startup or runtime crash inside `/api/index.ts` | Check Vercel → **Deployments → Function Logs**. Zod prints the exact missing/invalid env var (`DATABASE_URL`, `DIRECT_URL`, `SESSION_SECRET`, `CRON_SECRET`, `APP_URL`). |
| **Too many connections** | Direct Neon URL used at runtime instead of pooled URL, or multiple `PrismaClient` instances | Make sure `DATABASE_URL` uses Neon's **`-pooler`** hostname, `DIRECT_URL` uses the non-pooler hostname, and imports use the shared `server/src/db.ts` singleton. |
| **relation "..." does not exist** | Database migrations were not applied | Ensure `vercel-build` runs `prisma migrate deploy --schema=server/prisma/schema.prisma` and `server/prisma/migrations/0001_init/migration.sql` is committed. |
| **Cookies not saving** | `APP_URL` mismatch, HTTP instead of HTTPS, or cross-domain API URL | Access the app via HTTPS on the same domain as `/api`, verify `APP_URL` matches the deployed origin exactly, and confirm `app.set('trust proxy', 1)` is active. |
| **Build fails with type errors** | Strict TypeScript failure in `client` or `server` | Run `npx tsc --noEmit -p client/tsconfig.json` and `npx tsc --noEmit -p server/tsconfig.json` locally and fix every error before pushing. |
| **Cron returns 401** | `CRON_SECRET` missing or mismatched between Vercel and GitHub Actions | Copy the exact same `CRON_SECRET` value into both Vercel Environment Variables and GitHub Actions Secrets, redeploy Vercel, and re-run the workflow. |
