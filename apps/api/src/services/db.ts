import { Caller, Forbidden, NotFound } from "@repo/domain"
import { makePostgrest, Postgrest, SupabaseProject, type PostgrestRequest } from "@repo/supabase"
import { Effect, Schema } from "effect"
import { HttpClient } from "effect/http"

/**
 * Built once per group: provides PostgREST as the request's caller (after the
 * bearer check) to a handler.
 */
export const makeWithDb = Effect.gen(function* () {
  const project = yield* SupabaseProject
  const client = yield* HttpClient.HttpClient
  return <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, Exclude<R, Postgrest> | Caller> =>
    Effect.flatMap(Caller, (caller) =>
      Effect.provideService(effect, Postgrest, makePostgrest(project, caller.token, client)))
})

export const query = <A>(request: PostgrestRequest, schema: Schema.Decoder<A>) =>
  Postgrest.use((db) => db.request(request, schema))

/** The one row a filtered query returns, or 404. */
export const one = <A>(request: PostgrestRequest, row: Schema.Decoder<A>, what: string) =>
  query(request, Schema.Array(row)).pipe(
    Effect.flatMap((rows) =>
      rows[0] === undefined ? Effect.fail(new NotFound({ message: `${what} not found.` })) : Effect.succeed(rows[0])
    ),
  )

/** `limit` and `offset` as PostgREST parameters, asking for one extra row to tell whether more follow. */
export const pageParams = (query: { readonly limit?: number | undefined; readonly offset?: number | undefined }) => {
  const limit = query.limit ?? 50
  const offset = query.offset ?? 0
  return { limit, offset, params: { limit: String(limit + 1), offset: String(offset) } }
}

export const toPage = <A, B>(rows: ReadonlyArray<A>, page: { limit: number; offset: number }, map: (row: A) => B) => {
  const hasMore = rows.length > page.limit
  return {
    items: rows.slice(0, page.limit).map(map),
    hasMore,
    nextOffset: hasMore ? page.offset + page.limit : null,
  }
}

const GrantRow = Schema.Struct({
  client_id: Schema.String,
  client_name: Schema.String,
  agency_id: Schema.String,
  agency_name: Schema.String,
  access: Schema.Literals(["read", "read_write"]),
  role: Schema.Literals(["owner", "admin"]),
})

/** The calling app's grant. The database refuses a revoked one before this returns. */
export const currentGrant = query({ method: "POST", path: "rpc/oauth_current_grant", body: {} }, Schema.Array(GrantRow)).pipe(
  Effect.flatMap((rows) =>
    rows[0] === undefined
      ? Effect.fail(new Forbidden({ code: "app_access_revoked", message: "This app is no longer connected to Dental Insight." }))
      : Effect.succeed(rows[0])
  ),
)

/** Fails with 403 unless the grant allows adding and editing tasks. */
export const requireWrite = currentGrant.pipe(
  Effect.flatMap((grant) =>
    grant.access === "read_write"
      ? Effect.succeed(grant)
      : Effect.fail(new Forbidden({
        code: "read_only",
        message: "This app has read-only access. Connect it again with Read and write to add or edit tasks.",
      }))
  ),
)
