# MongoDB Persistence

## Database ownership

The AI microservice uses an independent logical database named `ai_service_db`. It may share a MongoDB Atlas cluster with Taans, but it must use dedicated credentials and must not access Taans users, products, orders, roles, or permissions collections.

Future AI models should store external application user identifiers rather than duplicating or importing Taans user documents.

## Environment variables

| Variable                              | Purpose                          | Default                |
| ------------------------------------- | -------------------------------- | ---------------------- |
| `MONGODB_URI`                         | MongoDB connection string        | Required in production |
| `MONGODB_DB_NAME`                     | Explicit database name           | `ai_service_db`        |
| `MONGODB_MAX_POOL_SIZE`               | Maximum driver pool size         | `10`                   |
| `MONGODB_MIN_POOL_SIZE`               | Minimum driver pool size         | `0`                    |
| `MONGODB_SERVER_SELECTION_TIMEOUT_MS` | Initial server-selection timeout | `10000`                |

The service accepts `mongodb://` and `mongodb+srv://` values and rejects invalid pool or production URI configuration at startup.

## Local setup

Start a local MongoDB instance. If `.env` does not exist, initialize it from the safe example:

```bash
[ ! -f .env ] && cp .env.example .env
nvm use 24
npm run dev
```

If `.env` already exists, preserve its values and add or update only the required MongoDB entries. Set `MONGODB_URI` in `.env` only. Do not commit the real URI.

## MongoDB Atlas setup

1. Prefer an existing free Atlas cluster.
2. Create a dedicated database user for the AI service.
3. Grant `readWrite` only on `ai_service_db`.
4. Do not grant cluster-admin or administrative database roles.
5. Use the existing Atlas network configuration if it already permits Render outbound traffic.
6. Do not add `0.0.0.0/0` without reviewing the security tradeoff and explicit approval.
7. Obtain the `mongodb+srv://` connection string and place it only in local `.env` or Render's secret environment setting.

Do not send passwords or connection strings in chat or commits.

## Connection lifecycle

`src/config/database.ts` owns the shared Mongoose connection pool and concurrent initialization promise. It does not create a connection per request.

Mongoose connection events are logged centrally with sanitized metadata. `/ready` performs a bounded MongoDB ping rather than relying only on Mongoose's cached state.

Production startup requires a valid URI, connects before accepting HTTP traffic, and exits non-zero on initial connection failure.

## Liveness and readiness

- `/health` reports process liveness and remains independent of MongoDB.
- `/ready` reports database readiness and returns HTTP 503 during startup, database failure, or shutdown.
- Render's Blueprint uses `/ready` because MongoDB is required for application traffic. A database outage can make the deployment unhealthy; `/health` remains available for process liveness diagnostics when the HTTP server is running.

Render's health-check configuration is applied through a Blueprint sync/deploy. The current live Render setting must be confirmed after release; the repository Blueprint specifies `/ready`.

## Graceful shutdown

Shutdown marks the service not ready, closes HTTP listeners, allows a bounded shutdown period, closes active HTTP connections only after timeout, closes Mongoose, and exits.

Repeated termination signals do not restart shutdown concurrently.

## Render environment

The Blueprint declares `MONGODB_URI` with `sync: false`, so the value must remain in Render's protected environment configuration and is never stored in the repository. Set the database name and pool/time-out values using the listed defaults. The Blueprint uses `/ready` and only auto-deploys after CI checks pass.

When rolling credentials, update Render's secret environment value and the local `.env` independently. Never paste the connection URI into chat or logs.

## Testing

Vitest uses `mongodb-memory-server` for isolated database tests. GitHub Actions uses a temporary MongoDB 7 service container for compiled application smoke tests. Production credentials are never required in CI.
