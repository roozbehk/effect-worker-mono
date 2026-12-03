# API

Dental Insight's public REST API at `api.dentalinsight.app`, serving the
`DentalApi` contract from `@repo/contracts/api` under `/v1`.

- `src/index.ts` reads the Supabase project and public URL from `env` and exports the Worker.
- `src/runtime.ts` assembles the groups, the bearer `Authorization` middleware, ProblemDetails, and the RFC 9728 metadata route. It adds `WWW-Authenticate` to every 401 so OAuth clients find Supabase Auth. `Worker.make` builds it once per isolate.
- `src/services/auth.ts` verifies the token (`@repo/supabase`) and provides the `Caller`. Only tokens from connected apps (a `client_id` claim) pass.
- `src/services/db.ts` provides PostgREST as the caller to each handler (`makeWithDb`), plus paging and the current grant. `requireWrite` refuses writes for `read` grants before the database does.
- `src/handlers/` map PostgREST rows to the contract's camelCase shapes.

## Security model

The database is the boundary, not this Worker: a connected app holds the same
token and can call PostgREST directly. dentalinsight.app's migration
`20270111120000_oauth_app_access.sql` keeps tokens with a `client_id` to a live
grant held by an Owner or Admin, to the read tables of the grant's agency, and
to idea/completed/discarded task writes for `read_write` grants. To expose a
new table, change that gate first (with a pgTAP test), then add the endpoint.

## Commands

```bash
bun run dev        # wrangler dev on :8787 (needs .dev.vars, see .dev.vars.example)
bun run check      # Type-check the app and its tests
bun test           # Worker tests against a fake Supabase (JWKS + PostgREST)
bun run cf-typegen # Regenerate Env types after binding changes
```
