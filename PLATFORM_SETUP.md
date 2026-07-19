# Spark Squad independent deployment

The application is self-hosted and has no platform-specific runtime, build plugin, authentication layer, or deployment configuration. The React interface, Express API, PostgreSQL account platform, and Python RF engines are built into one portable container image.

## One-command local stack

Install Node.js 24, pnpm, and Docker, then run:

```text
pnpm self-host:setup
pnpm self-host:up
```

The setup command creates a private `.env` with a random database password. Docker Compose starts PostgreSQL, waits for it to become healthy, builds the application, applies SQL migrations under an advisory lock, starts the server, and persists both database and simulation-run data in named volumes.

Open `http://localhost:3000`. Check status with `docker compose ps` and logs with `docker compose logs -f application`.

## Public production deployment

Deploy the same `Dockerfile` and `compose.yaml` on any Docker-capable VPS or container host. Put an HTTPS reverse proxy or load balancer in front of port 3000 and update:

- `PUBLIC_APP_URL`: exact public HTTPS origin.
- `POSTGRES_PASSWORD`: generated automatically by `pnpm self-host:setup`.
- `GOOGLE_CLIENT_ID`: optional Google Identity Services web client ID.
- `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`: production bot protection.
- `RESEND_API_KEY` and `EMAIL_FROM`: transactional verification/support email using an owned sending domain.

Provider credentials belong only in the host's secret manager or private `.env`; never commit them. Email/password registration intentionally fails closed in production when email delivery or bot protection has not been configured.

## Owner and backend authority

The permanent owner is `abdallahrafat123123@gmail.com`. Owner authority and Pro access derive only from that exact normalized, verified identity. The owner cannot be assigned, blocked, deleted, or downgraded through normal administration.

The Express API is the authority for sessions, verification, profiles, plans, invitations, saves, activity, friendships, messaging, sharing, support, network logs, administrator operations, and deletion cascades. The browser never decides its own role or plan.

## Verification

```text
pnpm --filter @workspace/api-server typecheck
pnpm --filter @workspace/api-server test
pnpm --filter @workspace/wifi-sim typecheck
pnpm run deploy:build
docker compose config
docker compose build
```
