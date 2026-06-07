# Cloudflare Migration

This repo now has a Cloudflare Workers path that avoids Render cold starts:

- `client/dist` is served as Workers Static Assets.
- `/api/*` runs through the Hono Worker in `worker/src/index.ts`.
- Mongo/Mongoose data is replaced by Cloudflare D1 tables in `worker/migrations/0001_initial.sql`.
- Recipe images are intentionally ignored for now.
- Image analysis sends compact JSON/base64 from the browser so the Worker does minimal CPU work on the free tier.

## First-Time Cloudflare Setup

```sh
cd worker
npm install
npm run d1:create
```

Copy the created D1 database id into `wrangler.jsonc`:

```jsonc
"database_id": "REPLACE_WITH_D1_DATABASE_ID"
```

Then create the secret and apply migrations:

```sh
cd worker
npx wrangler secret put ANTHROPIC_API_KEY --config ../wrangler.jsonc
npm run d1:migrations:remote
npm run d1:seed-backups:remote
```

## Local Cloudflare Run

```sh
npm run dev:cloudflare
```

This builds the Vite client, starts `wrangler dev`, serves the SPA from `client/dist`, and routes `/api/*` to the Worker.

For local D1 schema setup:

```sh
cd worker
npm run d1:migrations:local
npm run d1:seed-backups:local
```

## Tests

Worker API tests:

```sh
npm run test:worker
```

Mongo-to-D1 import mapping test:

```sh
npm run test:migration
```

Cloudflare-backed browser tests run the same e2e suite against Wrangler on port `8788`:

```sh
npm run test:e2e:cloudflare
```

## Deploy

```sh
npm run deploy:cloudflare
```

If deploy uploads the Worker but fails with:

```text
You need to register a workers.dev subdomain before publishing to workers.dev
```

open [Workers & Pages](https://dash.cloudflare.com/?to=%2F%3Aaccount%2Fworkers-and-pages), register an account-level `workers.dev` subdomain once with **Change** next to **Your subdomain**, then rerun `npm run deploy:cloudflare`. Alternatively, add a custom domain/route to `wrangler.jsonc` and deploy to that route instead of `workers.dev`.

## Data Deployment

The schema, static data, and personal user history are deployed separately:

```sh
cd worker
npm run d1:migrations:remote
npm run d1:seed-backups:remote
```

`d1:seed-backups:remote` loads static meal catalog and recipe data from the checked-in backups. Recipe images are imported as empty arrays.

Personal user data still comes from Mongo. The importer reads the current Mongo collections (`meals`, `weightentries`/`weight_entries`, `settings`, `trainings`/`training`) and replaces only the personal D1 tables (`meals`, `weight_entries`, `settings`, `training`).

If you have the production Mongo connection string available locally, import personal user data directly:

```sh
MONGO_URI="mongodb+srv://..." npm run d1:import-mongo:remote
```
