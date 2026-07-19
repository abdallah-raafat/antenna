# Spark Squad Antenna Simulator

An animated antenna and wireless-coverage simulator with a Cloudflare-native backend.

## Production architecture

- Cloudflare Worker running the Vinext application and authenticated API
- Cloudflare D1 for accounts, authorization, plans, simulations, collaboration, support, sessions, network events, and audit records
- Cloudflare Workers KV for uploaded and generated simulation images
- Google Identity Services for Google-only sign-in

The permanent owner is derived server-side from the canonical email in `artifacts/sites-app/src/server/core.ts`. The owner always receives the owner role and Pro plan.

## Local setup

1. Install Node.js 22 or newer and pnpm.
2. Run `pnpm install`.
3. Add `GOOGLE_CLIENT_ID` to `artifacts/sites-app/.dev.vars`.
4. Run `pnpm --filter @workspace/sites-app dev`.

## Deploy

The Worker, D1, and KV bindings are defined in `artifacts/sites-app/wrangler.jsonc`.

```sh
pnpm --filter @workspace/sites-app build
pnpm --filter @workspace/sites-app exec wrangler deploy
```

In Google Cloud Console, create a Web application OAuth Client ID and add the deployed Worker origin as an authorized JavaScript origin. Then set the same Client ID as the Worker `GOOGLE_CLIENT_ID` variable and redeploy.
