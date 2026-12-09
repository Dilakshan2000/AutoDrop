# Deployment

The repository root is this folder. `vercel.json` deploys two Vercel Services:

| Service | Framework | Root | Public path |
| --- | --- | --- | --- |
| `backend` | Express | `backend/` | `/api/*` |
| `frontend` | Vite | `frontend/` | `/*` |

Both services are public. There are no service bindings: the browser calls `/api` on the
same origin, and the top-level rewrite sends that traffic to the backend. Bindings only
work from server-side function code, and this app has no server-side service-to-service
calls.

## 1. Local Postgres

```powershell
docker compose up -d
cd backend
npx prisma migrate dev
npm run dev
```

`backend/.env` points at the local container:

```text
postgresql://autodrop:autodrop_dev_password@127.0.0.1:5433/autodrop?schema=public
```

The old SQLite file (`backend/prisma/dev.db`) is no longer used.

## 2. Production database

Create a hosted Postgres database (Neon, Vercel Postgres, Supabase, etc.), then apply the
migration with the **direct/non-pooled** connection string:

```powershell
cd backend
$env:DATABASE_URL="postgresql://USER:PASSWORD@HOST/DB?sslmode=require"
npx prisma migrate deploy
```

After migrating, set the runtime `DATABASE_URL` in Vercel. For serverless traffic, prefer
the provider's pooled connection string (for Neon, the `-pooler` host). The migration
command above should still use the direct host.

## 3. Vercel environment variables

Set these for Production (and Preview if you want previews to work):

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Hosted Postgres connection string |
| `JWT_SECRET` | Random string, at least 32 characters |
| `ENCRYPTION_KEY` | Random string, at least 32 characters |
| `FRONTEND_URL` | `https://<your-domain>` |
| `ALIEXPRESS_REDIRECT_URI` | `https://<your-domain>/api/auth/aliexpress/callback` |

Add the same callback URL to the AliExpress Open Platform app configuration.

Vercel sets `NODE_ENV=production` automatically. Do not set it manually: npm may then
skip devDependencies, and the `postinstall` step that runs `prisma generate` will fail.

`JWT_SECRET` and `ENCRYPTION_KEY` are required at startup. Changing `ENCRYPTION_KEY`
invalidates previously encrypted AliExpress tokens.

## 4. Deploy

Import the GitHub repository into Vercel. The repository root is this folder, so no
"Root Directory" override is needed. Vercel reads `vercel.json`, builds both services, and
exposes them on one domain.

## Known limitations on Vercel

- **Background imports:** `POST /api/products/import` replies, then processes the job in an
  async IIFE. A serverless function can freeze after the response, so imports may not
  finish. Use a queue (QStash, BullMQ/Redis) or make the import synchronous with a larger
  `maxDuration`.
- **Request duration:** AliExpress searches can take longer than the default function
  timeout. Raise `maxDuration` for the backend function if your plan allows it.
- **In-memory state:** rate limiting and any in-process maps are per function instance,
  not shared across the deployment.

## Repository hygiene

These are currently tracked in git and should be untracked (the local files stay):

```powershell
git rm -r --cached backend/node_modules frontend/node_modules frontend/dist backend/.env
git add .gitignore
git commit -m "Stop tracking dependencies, build output, and local env"
```

Committing `node_modules` is especially risky for Vercel: the committed Windows binaries
can conflict with the Linux packages Vercel installs. `backend/.env` also contains local
development secrets; rotate them for production and remove the file from git history if the
repository is public.
