# Effect Worker Monorepo

A full-stack TypeScript monorepo built on [Effect](https://effect.website) v4 and
Cloudflare Workers. One set of schemas and contracts powers a REST API, a React
app talking to its Worker over RPC, a CLI, an MCP server, and schema-validated AI
operations. It's meant as a reference setup for new Effect projects, for people
and coding agents alike.

## What's inside

| Effect module | Where | Used for |
| --- | --- | --- |
| `Schema` | `packages/domain` | Branded types, typed errors, and validation shared by every app |
| `HttpApi` (`effect/http-api`) | `packages/contracts/src/api`, `apps/api` | The REST contract, its handlers, the OpenAPI document, and typed clients |
| `Rpc` (`effect/rpc`) | `packages/contracts/src/rpc`, `apps/react-app/worker` | Typed procedures between the React app and its Worker |
| `Atom` (`effect/reactivity`, `@effect/atom-react`) | `apps/react-app/src/atoms` | React queries and mutations with cache invalidation |
| `Command` (`effect/cli`) | `apps/cli` | A CLI that calls the API through the HTTP contract |
| `McpServer` (`effect/ai`) | `apps/mcp` | MCP tools that call the API through the HTTP contract |
| `LanguageModel` (`effect/ai`) | `packages/ai` | Schema-validated AI operations with prompt evals |
| `SqlClient` (`effect/sql`, `@effect/sql-pg`) | `packages/db` | Query programs over PostgreSQL |

## Quick start

Use Bun 1.4.5, pinned in `package.json`. Wrangler and the Cloudflare dev
servers also need a supported Node.js installation. The tests need Docker.

```bash
bun install      # Install dependencies
bun run build    # Build packages and apps
bun run check    # Type check
bun test         # Run all tests (Docker running)
```

Then start the app you're working on (see [Local development](#local-development)):

```bash
bun run --filter api dev         # REST API on http://127.0.0.1:8787
bun run --filter react-app dev   # React app + RPC Worker on http://localhost:3001
bun run --filter mcp dev         # MCP Worker on http://127.0.0.1:8788/mcp
bun apps/cli/src/index.ts --help # CLI
```

## Architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│                             Applications                             │
│  ┌────────────┐  ┌──────────────────┐  ┌────────────┐  ┌──────────┐  │
│  │    api     │  │    react-app     │  │    mcp     │  │   cli    │  │
│  │  REST API  │  │ SPA + RPC Worker │  │ MCP Worker │  │ Bun CLI  │  │
│  └────────────┘  └──────────────────┘  └────────────┘  └──────────┘  │
├──────────────────────────────────────────────────────────────────────┤
│                           Shared packages                            │
│ ┌────────┐ ┌───────────┐ ┌────────┐ ┌────────────┐ ┌──────┐ ┌──────┐ │
│ │ domain │ │ contracts │ │   db   │ │ cloudflare │ │  ai  │ │  ui  │ │
│ └────────┘ └───────────┘ └────────┘ └────────────┘ └──────┘ └──────┘ │
└──────────────────────────────────────────────────────────────────────┘
```

The api Worker serves Dental Insight's public REST API at
`api.dentalinsight.app`, and the mcp Worker serves its MCP server at
`mcp.dentalinsight.app/mcp`. Both take a Supabase access token from a
connected app (OAuth 2.1) and the api Worker queries Supabase as that person,
so Row Level Security and the database's gate for connected apps decide what
it reaches. The mcp Worker and the CLI never touch the database: they call the
REST API through clients generated from the `DentalApi` contract. The
react-app Worker still owns the template's Postgres demo.

```
@repo/domain      schemas and errors                       (no internal deps)
@repo/contracts   HTTP and RPC definitions                 → domain
@repo/db          Drizzle schema, Database tag, queries    → domain (react-app demo)
@repo/supabase    token checks, PostgREST as the caller    → domain
@repo/cloudflare  Effect Worker adapter, typed bindings    (standalone)
@repo/ai          AI operations                            (standalone)
@repo/ui          React controls and design tokens         (standalone)
apps/*            entry points, handlers, live layers      → the above
```

## Applications

### `api`

Dental Insight's public REST API, built with `effect/http-api` and served at
`api.dentalinsight.app` under `/v1`. `GET /v1/openapi.json` is the OpenAPI
document. Every endpoint but `/v1/health` takes `Authorization: Bearer <token>`
from a connected app. See the [API guide](apps/api/CLAUDE.md).

| Endpoint | What it does |
| --- | --- |
| `GET /v1/me` | The person, agency, role and the app's access |
| `GET /v1/sub-accounts`, `/v1/sub-accounts/:id`, `/v1/sub-accounts/:id/team`, `/v1/team` | Practices and people |
| `GET /v1/tasks`, `/v1/tasks/:id` | Sophie's tasks, a page at a time |
| `POST /v1/tasks`, `PATCH /v1/tasks/:id`, `POST /v1/tasks/:id/status` | Add ideas, edit them, set idea, completed or discarded (`read_write` access) |
| `GET /v1/automations`, `/v1/automations/:id`, `/v1/automations/:id/runs`, `/v1/runs/:id` | Automations and their runs |
| `GET /v1/credits`, `/v1/usage` | Credit balances and AI jobs |

### `react-app`

A React SPA (Vite, TanStack Router, Tailwind) and an Effect RPC Worker on one
origin. The Worker serves the shared `UsersRpc` group at `/rpc`. Every other
path is a static asset with SPA fallback. React calls the procedures through
the typed client and atoms in `src/atoms/`.

Reusable controls and design tokens come from `@repo/ui` (`@repo/ui/button`,
`@repo/ui/text-field`). The app loads the UI SDK stylesheet and the shared theme
in `src/styles.css`.

### `mcp`

Dental Insight's MCP server (Streamable HTTP) at `mcp.dentalinsight.app/mcp`.
ChatGPT, Claude and other clients sign in through Supabase Auth and get tools
that call the API as the person. See the [MCP guide](apps/mcp/README.md).

### `cli`

A Bun CLI for the API. Set `DENTAL_TOKEN` to a connected app's access token.

```bash
bun apps/cli/src/index.ts health
DENTAL_TOKEN=... bun apps/cli/src/index.ts tasks list --status review
```

See the [CLI guide](apps/cli/README.md) for commands, exit codes, and tests.

## Packages

All packages use the `@repo/*` namespace.

### `@repo/domain`

Core schemas and errors (Effect Schema). Errors carry their HTTP status, so the
API maps them automatically:

```typescript
export class UserNotFoundError extends S.TaggedError<UserNotFoundError>()(
  "UserNotFoundError",
  { id: S.Number, message: S.String },
  { httpApiStatus: 404 }
) {}
```

### `@repo/contracts`

The contract between clients and servers.

- `@repo/contracts/api`: `DentalApi` (served under `/v1`), its `Authorization` bearer middleware, and `ApiOriginSchema` for client configuration
- `@repo/contracts/rpc`: `UsersRpc` (`getUser`, `listUsers`, `createUser`)

### `@repo/db`

Drizzle tables and migrations, the `Database` service, the scoped `connect`
factory, and reusable query programs written with the Effect SQL template tag
and decoded with Effect Schema.

```typescript
import { UserQueries } from "@repo/db/queries"

// The caller provides the Database service.
const user = yield* UserQueries.findUserById(id)
```

See the [DB package guide](packages/db/README.md) for adding queries, changing
the schema, and testing against Postgres.

### `@repo/supabase`

What the API and MCP Workers share for Supabase: `makeTokenVerifier` checks a
connected app's access token against the project's published keys,
`makePostgrest` queries PostgREST with the caller's own token, and
`resourceMetadata` and `bearerChallenge` publish the OAuth protected resource
metadata (RFC 9728) that sends MCP clients to Supabase Auth. Nothing here uses
the secret key.

### `@repo/cloudflare`

The Effect Worker adapter and typed binding wrappers. `Worker.make` owns the
isolate and request scopes. `makeCloudflare` gives cast-free accessors over the
`Env` generated by `wrangler types`:

```typescript
const { hyperdrive, r2, kv, queue } = makeCloudflare<Env>(() => env)

// In a handler:
const { connectionString } = yield* hyperdrive((e) => e.HYPERDRIVE)
```

### `@repo/ai`

Schema-validated AI operations built on `LanguageModel.generateObject`, with
versioned prompt layers and a prompt eval runner. The example drafts an email
and runs without credentials. See the [AI package guide](packages/ai/README.md).

### `@repo/ui`

React controls, component CSS, and design tokens built on UI SDK.

## Worker lifecycle

Every Worker is built with `Worker.make`. The router, handler layers, and RPC
server or MCP registrations are built once per isolate and reused across
requests. Each request gets a fresh scope and the Cloudflare execution context.

Database connections are per request. The entry point passes a database layer
to the handlers. After a request is decoded, the handler provides that layer:
it reads the Hyperdrive binding, opens a connection, and releases it when the
request's scope closes. Each call in an RPC batch owns its connection. Health
and OpenAPI never connect.

Because queries only ask for the `Database` service, the same contracts,
handlers, and queries can run anywhere. Only the entry point decides how the
services are provided.

## Local development

Start Postgres and apply the migrations:

```bash
cd packages/db
docker compose up -d --wait
DATABASE_URL=postgres://postgres:postgres@localhost:5432/effect_worker bun run db:migrate
```

Wrangler simulates Hyperdrive locally from an environment variable whose suffix
matches the binding name. Export it, or put it in a `.env` file (already in
`.gitignore`):

```bash
CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE="postgres://postgres:postgres@localhost:5432/effect_worker"
```

The react-app demo deploys with `bun run --filter react-app deploy` once its
Hyperdrive ID is set in `wrangler.jsonc`.

### Dental Insight API and MCP

Run the local Supabase stack from dentalinsight.app (`supabase start`), copy
`apps/api/.dev.vars.example` and `apps/mcp/.dev.vars.example` to `.dev.vars`
with the local stack's URL and publishable key, then:

```bash
bun run --filter api dev   # http://127.0.0.1:8787/v1
bun run --filter mcp dev   # http://127.0.0.1:8788/mcp
```

Deploy the API first, since the MCP Worker binds to it:

```bash
cd apps/api && bunx wrangler secret put SUPABASE_PUBLISHABLE_KEY && bunx wrangler deploy
cd apps/mcp && bunx wrangler deploy
```

Both use custom domains on the `dentalinsight.app` zone. The database side
(the OAuth server, the consent page and the gate migration) ships from
dentalinsight.app; see its `docs/api.md`.

## Project structure

```
effect-worker-mono/
├── apps/
│   ├── api/                  # REST API Worker
│   │   └── src/
│   │       ├── index.ts      # Entry point: selects the live layers
│   │       ├── runtime.ts    # Router and API groups
│   │       ├── handlers/     # Handler implementations
│   │       └── services/     # Request-time service layers
│   ├── react-app/
│   │   ├── src/              # SPA: routes and atoms calling /rpc
│   │   └── worker/           # Effect RPC server (UsersRpc) at /rpc
│   ├── mcp/                  # MCP Worker: tools and generated API client
│   └── cli/                  # Bun CLI: commands and generated API client
├── packages/
│   ├── domain/               # Schemas and errors
│   ├── contracts/            # api/ (HttpApi) and rpc/ (RpcGroup)
│   ├── db/                   # Drizzle schema, migrations, connect, queries
│   ├── cloudflare/           # Worker adapter and binding wrappers
│   ├── ai/                   # AI operations, examples, and evals
│   └── ui/                   # React controls and design tokens
├── .agents/skills/           # Agent skills: effect-atom, ui-sdk
├── .claude/skills/           # Agent skill: effect-v4
└── repos/effect/             # Vendored Effect source, for reference
```

## Scripts

| Command | Description |
| --- | --- |
| `bun run build` | Build packages and apps |
| `bun run check` | Type check every package and app |
| `bun test` | Run all tests (Docker running) |
| `bun run test:db` | Run the PostgreSQL suite |
| `bun run coverage` | Generate a coverage report |
| `bun run clean` | Remove package `dist` folders |

GitHub Actions runs the build, type check, migration check, and tests on every
push and pull request to `main`.

## Working with agents

[CLAUDE.md](CLAUDE.md) and [AGENTS.md](AGENTS.md) cover the commands, the
package layout, where new code goes, and which skill to follow for Effect Atom
and UI SDK work. Effect v4's web docs lag behind the code, so the effect-v4
skill points agents at real source: the installed `node_modules/effect` is
the exact version in use, and `repos/effect` is an older vendored snapshot.

## Tech stack

| Category | Technology |
| --- | --- |
| Runtime | Cloudflare Workers (Bun for the CLI) |
| Framework | Effect v4 (`effect@4.1.5`) |
| HTTP | `effect/http`, `effect/http-api` |
| RPC | `effect/rpc` |
| CLI | `effect/cli`, `@effect/platform-bun` |
| MCP and AI | `effect/ai`, `@effect/ai-openai` (evals) |
| UI | React 19, Vite, TanStack Router, Tailwind, UI SDK, `@effect/atom-react` |
| Database | PostgreSQL via `@effect/sql-pg` and Hyperdrive; Drizzle ORM `0.45.4` schema, Drizzle Kit `0.31.11` migrations |
| Build and test | Bun workspaces, TypeScript, Bun test |
| Deployment | Wrangler |

## License

See [LICENSE](./LICENSE) for details.
