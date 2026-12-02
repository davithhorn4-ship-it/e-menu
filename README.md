# e-menu-api

HTTP API for the E-Menu project: NestJS 11, Prisma 7 and PostgreSQL.

It starts from the structure of `b-microfinance-api` (auth, users, role
permissions, the common HTTP layer, Prisma and Swagger). None of the loan or
accounting business logic came with it.

## What is included

| Area | Where | Notes |
| --- | --- | --- |
| Bootstrap | `src/main.ts` | CORS from `APP_URLS`, helmet, hpp, compression, JSON-only bodies, global validation, attach `req.user`, keep-alive tuning |
| Config | `src/config/env.validation.ts` | Joi schema. The app refuses to start when a required variable is missing |
| Prisma | `prisma.config.ts`, `prisma/schema.prisma`, `src/prisma` | `@prisma/adapter-pg`. Every write to `user` drops that user from the auth cache |
| HTTP layer | `src/common/http` | Error filter (`{ success:false, error, meta }`), `meta.path`/`meta.timestamp` interceptor, cookie options, Swagger |
| Guards | `src/common/guard` | Global order: throttle → JWT → CSRF origin (cookie auth) → `@Roles` → `@RequirePermissions` |
| Decorators | `src/common/decorators` | `@Public`, `@SkipCsrf`, `@Roles`, `@RequirePermissions` |
| Auth strategy | `src/common/strategy` | Passport JWT (Bearer or `accessToken` cookie) and a short-lived auth-user cache |
| Auth | `src/modules/auth` | Login, refresh with rotation (one session per device), logout, `GET /auth/me` |
| Users | `src/modules/users` | List/search/paginate, create, update, reset password, delete |
| Roles & permissions | `src/modules/permissions` | Permission catalog in code, synced into the DB on start; `GET/PUT /roles/:role/permissions`, `GET /auth/me/permissions` |
| Settings | `src/modules/settings` | Single-row app settings (`appName`, `defaultLocale`, `currency`) |
| Health | `src/common/http/health.controller.ts` | `GET /health` (liveness) and `GET /health/db` (database) |
| Orders | `src/modules/orders` | Guest: `POST /public/orders` (priced on the server from the published menu), `GET /public/orders/:viewToken`, new KHQR / pay now. Staff: `GET /orders`, `POST /orders/staff` (point of sale), `collect`, `counter-khqr`, `clear`, `refunds`, `kitchen-ticket`, `kitchen-status`. Only a verified callback or staff collecting makes an order PAID |
| KHQR payments | `src/modules/orders/payments.service.ts`, `khqr.ts` | The server builds every KHQR (`KHQR_*` in `.env`). `POST /webhooks/khqr` takes signed callbacks (HMAC-SHA256 with `KHQR_WEBHOOK_SECRET`), matches reference and amount, and processes each event once (`payment_events`, partial unique index). `GET /payments/callbacks`. `KHQR_DEMO_PAY=true` adds local demo pay buttons (refused in production) |
| Staff calls | `src/modules/service-calls` | Guest: `POST/GET/DELETE /public/tables/:token/call` (no sign-in, rate-limited, 30 s cooldown, one open call per table). Staff: `GET /service-calls`, `POST /service-calls/:id/done` |
| Shift closes | `src/modules/shifts` | `GET /shift-closes`, `GET /shift-closes/current`, `POST /shift-closes`. The server adds up the drawer and every total; a close is frozen |
| Printer settings | `src/modules/print-settings` | `GET/PUT /branches/:branchId/print-settings` (defaults until saved) |
| Audit | `src/modules/audit` | `AuditService.record()` from services after sensitive actions (staff accounts, branch delete, menu publish, QR regenerate, shift close, printer settings). Insert-only, no endpoint, never secrets |

### Roles

`ADMIN` and `DEVELOPER` have full access: they pass every `@Roles` and
`@RequirePermissions` check, and their grants cannot be edited. `MANAGER` and
`STAFF` get the keys stored in `role_permissions`. The seed writes the defaults
from `DEFAULT_ROLE_PERMISSIONS`. A `MANAGER` can only manage `STAFF` accounts.

To add a permission, add its key to
`src/modules/permissions/permission-catalog.ts`. It is inserted on the next start.

### Database tables

`users`, `refresh_sessions`, `permissions`, `role_permissions`, `app_settings`.
There is one migration: `prisma/migrations/20261113000000_init`.

## Run it locally

Requirements: Node 22+, npm, and PostgreSQL. Run `docker compose up -d db` to
start Postgres on `localhost:5432`.

```bash
npm install
```

```bash
cp .env.example .env
```

In `.env`, set `DATABASE_URL`, both JWT secrets and the `SEED_ADMIN_*` values.
The seed admin password must be at least 12 characters.

```bash
npm run db:migrate
```

```bash
npm run db:seed
```

```bash
npm run start:dev
```

- Health: <http://localhost:4000/health> and <http://localhost:4000/health/db>
- Swagger UI: <http://localhost:4000/docs> (JSON at `/docs-json`; turn it off with `SWAGGER_ENABLED=false`)

### Demo data (local only)

Set `SEED_DEMO=true` and `SEED_DEMO_PASSWORD` (min 8 characters) in `.env`, then
run `npm run db:seed`. It adds only what is missing, so running it again is
safe and existing rows (and passwords) are left as they are:

| What | Details |
| --- | --- |
| Branches | Main Branch (`A`) and Riverside (`B`), Khmer and English names |
| Accounts | `owner@demo.com` (ADMIN, shop OWNER), `manager@demo.com` (MANAGER, Main Branch), `cashier@demo.com` (STAFF, CASHIER, Main Branch), `kitchen@demo.com` (STAFF, KITCHEN, Main Branch), `malis@demo.com` (MANAGER, Riverside) |
| Menu | 6 categories, 7 option groups, 15 products (some with Small/Large sizes), published as version 1 |
| Tables | Main Branch T1–T8 and a counter QR; Riverside R1–R4 |
| QR links | Main Branch: WiFi, map, Facebook, Telegram; Riverside: WiFi, map |
| Orders | 4 weeks in both branches: paid by cash or KHQR, pay later, failed/expired KHQR, refunds, and today's open orders |
| Shift closes | Daily Z reports for the last 7 days (Main Branch), with audit entries |
| Staff calls | Handled calls from the last days and two open calls per branch |
| Printer settings | Main Branch 80 mm auto print; Riverside 58 mm, 2 copies, Khmer |

To make fresh order history dated from today, run the seed once with
`SEED_DEMO_RESET=true`: it deletes orders, shift closes and staff calls (menu,
tables, staff and settings stay) and seeds them again. Local databases only.

New demo accounts sign in with `SEED_DEMO_PASSWORD`. There is no KITCHEN
account role yet, so the kitchen account signs in as STAFF.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run build` | `prisma generate`, then `nest build` into `dist/` |
| `npm run typecheck` | `tsc --noEmit` for `src` and the seed |
| `npm test` | Unit tests (no database needed) |
| `npm run test:e2e` | Boots the app against `DATABASE_URL`: health, docs, auth refusal |
| `npm run db:migrate` / `db:migrate:dev` | `prisma migrate deploy` / `prisma migrate dev` |
| `npm run db:seed` | Permission catalog, default grants, the first admin and the shop; with `SEED_DEMO=true` also the demo data above. It only adds rows |
| `npm run start:prod` | `node dist/main` |

## Docker

`Dockerfile` builds with `npm ci` and runs `node dist/main` as the `node` user.
`docker-compose.yml` runs Postgres, the API and a one-off `migrate` service:

```bash
docker compose --profile tools run --rm migrate
```

## Response shape

Success: `{ success: true, data, meta: { path, timestamp } }`.
Error: `{ success: false, error: { code, message, type }, meta: { statusCode, timestamp, path } }`.
Timestamps are ISO 8601 in UTC.
