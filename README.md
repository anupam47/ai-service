# AI Service

Independent Node.js and TypeScript microservice foundation for the AI features of an existing MERN RBAC e-commerce application.

## Project objectives

- Provide a secure, observable Express 5 service foundation.
- Support future AI features with feature-based modular architecture.
- Keep authentication, persistence, and LLM providers isolated behind future integration boundaries.
- Do not modify or access the existing Taans backend or frontend.

## Technology stack

- Node.js 24 LTS (recommended)
- TypeScript and NodeNext/ESM
- Express 5
- Zod
- Pino and Pino HTTP
- Pino Pretty for development
- Helmet and CORS
- npm, TSX, ESLint, and Prettier

## Architecture

The service uses feature-based modular architecture. Feature code belongs under `src/modules/<feature>` and is separated into routes, controllers, services, repositories, schemas, types, models, and provider-neutral prompt definitions as those responsibilities become necessary.

Global concerns live under `src/config`, `src/routes`, and `src/shared`. External systems live under `src/integrations`.

### Implemented structure

```text
ai-service/
├── src/
│   ├── config/
│   │   └── env.ts
│   ├── routes/
│   │   ├── index.ts
│   │   └── health.routes.ts
│   ├── shared/
│   │   └── logger/
│   │       └── logger.ts
│   ├── app.ts
│   └── server.ts
├── tests/
│   ├── unit/
│   └── integration/
├── .github/
│   └── copilot-instructions.md
├── .env
├── .env.example
├── package.json
├── package-lock.json
├── tsconfig.json
└── README.md
```

### Planned structure

```text
src/
├── modules/
│   └── interview/
│       ├── interview.routes.ts
│       ├── interview.controller.ts
│       ├── interview.service.ts
│       ├── interview.repository.ts
│       ├── interview.model.ts
│       ├── interview.schema.ts
│       ├── interview.types.ts
│       └── interview.prompts.ts
└── integrations/
    ├── auth/
    │   └── auth.client.ts
    └── llm/
        ├── llm.interface.ts
        ├── llm.types.ts
        ├── llm.service.ts
        └── providers/
            └── gemini.provider.ts
```

These folders are planned only. This foundation intentionally does not implement interview APIs, business logic, database access, authentication, or LLM providers.

## Prerequisites

- Node.js 24 LTS recommended
- npm

## Installation

```bash
npm install
cp .env.example .env
```

## Environment configuration

The application validates required environment variables at startup.

| Variable        | Description                                    | Default       |
| --------------- | ---------------------------------------------- | ------------- |
| `NODE_ENV`      | `development`, `test`, or `production`         | `development` |
| `PORT`          | HTTP listening port                            | `5001`        |
| `SERVICE_NAME`  | Service name used in logs and health responses | `ai-service`  |
| `CLIENT_ORIGIN` | Allowed CORS origin                            | Required      |
| `LOG_LEVEL`     | Pino log level                                 | `info`        |

Invalid configuration fails startup. Never commit `.env` or real secrets.

## Development commands

```bash
npm run dev
npm run typecheck
npm run lint
npm run lint:fix
npm run format
npm run format:check
npm test
npm run test:watch
npm run test:coverage
```

## CI/CD

The repository uses `main` as the stable production branch and `develop` as the active development branch. Feature and fix work should use `feature/*` and `fix/*` branches, then merge into `develop` through normal pull requests.

Production changes enter `main` only through a pull request. GitHub Actions runs the `quality-gate` status check on pushes and pull requests, and the release script enables native merge-commit auto-merge after creating or reusing the PR.

Dry-run a release without committing or pushing:

```bash
npm run release:dev -- "feat: implement feature" --dry-run
npm run release:dev -- "feat: implement feature"
```

The release script requires GitHub CLI authentication and a configured `origin` remote. It does not authenticate automatically or bypass GitHub checks.

The public repository is https://github.com/anupam47/ai-service. `main` currently requires pull requests and the `quality-gate` status check. Native auto-merge and merge commits are enabled, while squash and rebase merges are disabled. Render deployment is not configured yet.

See [docs/ci-cd.md](./docs/ci-cd.md) for complete branch, GitHub, Render, recovery, and troubleshooting procedures.

## Production build

```bash
npm run build
npm start
```

The production entry point is `dist/server.js`.

## Health check

```http
GET /health
```

Returns process liveness information and HTTP 200. `/ready` reports MongoDB readiness.

## Production endpoints

- Health: https://ai-service-lzm9.onrender.com/health
- Readiness: https://ai-service-lzm9.onrender.com/ready
- Deployment metadata: https://ai-service-lzm9.onrender.com/version

The `/version` response contains the service name, package application version, deployed commit SHA when available, and runtime environment. It never exposes environment variables or secrets.

Render cold starts may temporarily delay the first response. Production verification compares the merge commit returned by `/version` with the merge commit on `main`.
The independent `/ready` endpoint returns HTTP 200 only when MongoDB is reachable and HTTP 503 during startup, shutdown, or database failure.

The Render Blueprint uses `/ready` as its deployment health check because MongoDB is required for application traffic. The live Render setting must be confirmed after the next Blueprint sync/deployment.

## Future roadmap

1. AI Interview Coach
2. AI Product Description Generation
3. Business Analytics Insights
4. RAG-based Customer Support Chatbot

These phases require separate implementation and may include database, authentication, and free-tier LLM integration.

## MongoDB persistence

MongoDB is optional for local development but required for `NODE_ENV=production`. The service uses the independent `ai_service_db` logical database and a dedicated Mongoose connection pool.

Configured variables:

- `MONGODB_URI`
- `MONGODB_DB_NAME`
- `MONGODB_MAX_POOL_SIZE`
- `MONGODB_MIN_POOL_SIZE`
- `MONGODB_SERVER_SELECTION_TIMEOUT_MS`

See [docs/database.md](./docs/database.md).
