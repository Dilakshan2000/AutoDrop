# Deployment

AutoDrop is deployed as two apps from this monorepo:

| App | Platform | Root | Public URL |
| --- | --- | --- | --- |
| Frontend (React + Vite) | Vercel | `frontend/` | `https://auto-drop-mql6.vercel.app` |
| Backend (Express + Prisma) | Render | `backend/` | `https://<service>.onrender.com` |

The repository root is this folder (`packages/`). The backend is a long-running
Node process on Render, so background import jobs keep running after the HTTP
response is sent. The frontend calls the Render API directly; there is no
Vercel-to-Render proxy.

## 1. Local development

```powershell
docker compose up -d
cd backend
Copy-Item .env.example .env   # then fill in the values
npx prisma migrate deploy
npm run dev
```

In a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Vite proxies `/api` to `http://localhost:4000`, so no frontend env var is needed
locally.

## 2. Database

Use a hosted PostgreSQL database (Render Postgres, Neon, Supabase, etc.). Use the
**direct/non-pooled** connection string for `DATABASE_URL` on Render: migrations
run at startup and pooled PgBouncer URLs can reject them. Prisma maintains its
own connection pool.

Migrations are applied automatically by `npm start`:

```json
"start": "prisma migrate deploy && node dist/index.js"
```

The initial migration is `backend/prisma/migrations/20261209095026_init`. It only
creates tables, indexes, and foreign keys; it does not drop or reset data.

To apply migrations manually against a direct URL:

```powershell
cd backend
$env:DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DB?sslmode=require"
npm run prisma:migrate
```

## 3. Render backend

Create a **Web Service**:

| Setting | Value |
| --- | --- |
| Language / Runtime | Node |
| Branch | `main` |
| Root Directory | `backend` |
| Build Command | `npm install && npm run build` |
| Start Command | `npm start` |
| Health Check Path | `/health` |

Do **not** set `NODE_ENV=production` in Render. Render applies environment
variables to the build as well as the runtime, and a production `NODE_ENV` makes
`npm install` skip `devDependencies`, which removes TypeScript and breaks
`npm run build`. The app detects production at runtime from Render's `RENDER`
environment marker instead, so `SameSite=None; Secure` cookies and strict CORS
still apply.

`package.json` pins Node to `>=24.0.0 <25.0.0` to match Render's current default
and the version used for local testing.

The same settings are available as a Blueprint in `render.yaml`.

### Required environment variables

| Variable | Example / notes |
| --- | --- |
| `DATABASE_URL` | Direct PostgreSQL connection string |
| `JWT_SECRET` | Random string, at least 32 characters |
| `ENCRYPTION_KEY` | Random string, at least 32 characters |
| `FRONTEND_URL` | `https://auto-drop-mql6.vercel.app` |
| `ALIEXPRESS_REDIRECT_URI` | `https://<service>.onrender.com/api/auth/aliexpress/callback` |
| `JWT_EXPIRES_IN` | Optional, default `7d` |

Generate secrets with:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Do **not** set `PORT`; Render injects it and the server binds to `0.0.0.0`.

`FRONTEND_URL` may be a comma-separated list if you also want Vercel preview
deployments to call the API.

### Health check

`GET /health` returns:

```json
{ "status": "ok", "service": "autodrop-backend", "db": "up", "uptimeSeconds": 12, "timestamp": "..." }
```

It returns HTTP `503` with `"db": "down"` when the database is unreachable. No
credentials or connection details are exposed.

## 4. Vercel frontend

Import the repository into Vercel with **Root Directory = the repository root**
(`packages/`), or `frontend/` if you prefer a single-app project. The root
`vercel.json` builds `frontend/` and rewrites client-side routes to `index.html`.

Set this environment variable for Production (and Preview if needed):

| Variable | Value |
| --- | --- |
| `VITE_API_URL` | `https://autodrop-idqj.onrender.com` |

The app appends `/api` itself and will not duplicate it if the value already ends
in `/api`, so both `https://autodrop-idqj.onrender.com` and
`https://autodrop-idqj.onrender.com/api` are valid. All backend calls (auth,
products, import, export, settings, logs) go through one Axios instance built
from this value.

A committed `frontend/.env.production` sets the same origin so production builds
work even if the dashboard variable is missing; a dashboard/platform value takes
precedence. Redeploy after changing it, because Vite inlines `VITE_*` values at
build time.

Do not put backend secrets in any `VITE_*` variable; those values are embedded in
the public JavaScript bundle.

## 5. AliExpress callback

Register this URL in the AliExpress Open Platform app dashboard:

```text
https://autodrop-idqj.onrender.com/api/auth/aliexpress/callback
```

It must exactly match `ALIEXPRESS_REDIRECT_URI`. After the OAuth flow, the backend
redirects the browser back to `${FRONTEND_URL}/settings`.

The AliExpress App Key and App Secret are stored per user in the database via the
Settings page, not as environment variables.

## 6. Cookies and CORS

The SPA and API are on different origins. In production the backend therefore:

- sets auth cookies with `SameSite=None; Secure`;
- allows only the origin(s) in `FRONTEND_URL` and sends `Access-Control-Allow-Credentials`;
- handles `OPTIONS` preflight requests;
- trusts the first proxy hop (`trust proxy`) for correct client IPs.

Some browsers (notably Safari) block third-party cookies even with
`SameSite=None`. If login persists fail on such browsers, serve the API through
the same origin (for example a Vercel rewrite to the Render URL) instead of
calling Render directly.

## 7. Known limitations

- Render's free instance spins down after inactivity; the first request after
  idle is slow.
- AliExpress requests use a 30 s timeout with retries; an import of 100 products
  can take a few minutes. The Import page polls job status.
- Duplicate products are detected by AliExpress `productId` and updated in place
  instead of being inserted twice.
- Rate limiting values exist in the config but no per-route limiter is wired up.

## 8. Repository hygiene

`.env`, `node_modules`, `dist`, logs, and local SQLite files are ignored by
`packages/.gitignore`. Never commit real secrets. If secrets were committed in
the past, rotate `JWT_SECRET`, `ENCRYPTION_KEY`, and the AliExpress app secret.
