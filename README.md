# Fitness Freaks — Boys Section Fee & Member Portal

Production management portal for **Fitness Freaks** (DHA EME Sector, Lahore, Pakistan — Boys Section).

## Local Development

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables** (`.env`)
   Copy `.env.example` to `.env` and set your local secrets:
   - `SESSION_SECRET` (required, 32+ random characters)
   - `SMTP_USER` (`fitnessfreakspak@gmail.com`)
   - `SMTP_PASS` (the Gmail secret / 16-letter App Password; optional if entered later in Settings -> Email)
   - `OWNER_INITIAL_PASSWORD` & `MANAGER_INITIAL_PASSWORD` (optional; if omitted, visit `/setup` once)
   - `CRON_SECRET` & `DEV_PASSCODE` (optional)

3. **Run the full-stack server + Vite dev UI**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`. Local storage uses SQLite at `./data/fitness.sqlite`.

4. **Run unit tests**
   ```bash
   npm test
   ```

5. **Typecheck and build**
   ```bash
   npm run typecheck
   npm run build
   ```

## Deploying to Vercel + Neon Postgres

1. Push this repository to GitHub and import into Vercel.
2. Attach **Vercel Postgres (Neon)** so `DATABASE_URL` is automatically injected.
3. Set environment variables in Vercel Project Settings:
   - `APP_URL` (your production domain, e.g. `https://portal.fitnessfreaks.pk`)
   - `SESSION_SECRET` (random 32+ chars)
   - `SMTP_USER=fitnessfreakspak@gmail.com`
   - `SMTP_PASS` (the Gmail secret)
   - `CRON_SECRET` (random secret for Vercel Cron `Authorization: Bearer ...`)
   - `OWNER_INITIAL_PASSWORD` / `MANAGER_INITIAL_PASSWORD` (or use `SETUP_TOKEN` + `/setup`)
   - `DEV_PASSCODE` (only if you want `/_dev` active)
4. `vercel.json` is preconfigured with:
   - Daily check cron at `04:00 UTC` (9:00 AM `Asia/Karachi`) calling `/api/cron/daily`
   - Weekly owner report cron on Sundays at `16:00 UTC` (9:00 PM `Asia/Karachi`) calling `/api/cron/weekly`
5. Build command: `npm run vercel-build`.

## Security & Secrets

- Passwords use per-user random salt + `crypto.scryptSync`.
- Sessions use `HttpOnly`, `SameSite`, `Secure` (over HTTPS) signed JWTs in `ff_session`.
- The Gmail secret is only read from `process.env.SMTP_PASS` or stored encrypted with AES-256-GCM in the `secrets` table, and is never returned by any API or written to logs.
