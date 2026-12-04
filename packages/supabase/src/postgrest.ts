/**
 * PostgREST as the caller.
 *
 * Every query sends the caller's own access token, so Supabase runs it as that
 * person under Row Level Security, and the database's gate for connected apps
 * (dentalinsight.app: 20270111120000_oauth_app_access.sql) decides what it
 * reaches. Nothing here uses the secret key.
 *
 * @module
 */
import { Forbidden, NotFound, Unauthorized, UpstreamUnavailable } from "@repo/domain"
import { Context, Effect, Redacted, Schema } from "effect"
import { HttpClient, HttpClientRequest, type HttpClientResponse } from "effect/http"
import type { SupabaseProjectShape } from "./project"

export type PostgrestError = Unauthorized | Forbidden | NotFound | UpstreamUnavailable

export interface PostgrestRequest {
  readonly method: "GET" | "POST" | "PATCH"
  /** A table (`tasks`) or a function (`rpc/oauth_current_grant`). */
  readonly path: string
  /** PostgREST query parameters: `select`, filters such as `id=eq.<id>`, `order`, `limit`. */
  readonly params?: Readonly<Record<string, string>> | undefined
  readonly body?: unknown
}

export interface PostgrestShape {
  readonly request: <A>(request: PostgrestRequest, schema: Schema.Decoder<A>) => Effect.Effect<A, PostgrestError>
}

/** PostgREST for the request's caller. */
export class Postgrest extends Context.Service<Postgrest, PostgrestShape>()("@repo/supabase/Postgrest") {}

const ErrorBody = Schema.Struct({ code: Schema.optional(Schema.String), message: Schema.optional(Schema.String) })

const unavailable = () => new UpstreamUnavailable({ message: "Dental Insight is unavailable. Try again shortly." })

/** Turns a PostgREST error response into an error that is safe to return. */
export const toPostgrestError = (status: number, body: unknown): PostgrestError => {
  const { code, message } = Schema.decodeUnknownOption(ErrorBody)(body).pipe((option) =>
    option._tag === "Some" ? option.value : {}
  )
  // Supabase's gateway refusing our publishable key is our misconfiguration, not the caller's token.
  if (status === 401 && message !== undefined && /api key/i.test(message)) return unavailable()
  if (status === 401) {
    return new Unauthorized({
      message: code === "second_step_required"
        ? "Finish signing in to Dental Insight, then connect the app again."
        : "Sign in again: the access token is missing, expired or invalid.",
    })
  }
  if (code === "app_access_revoked" || code === "app_not_allowed") {
    return new Forbidden({ code, message: message ?? "Connected apps can't do this." })
  }
  if (status === 403 || code === "42501") {
    return new Forbidden({ code: "not_allowed", message: "Your access doesn't allow this." })
  }
  // 23503: a foreign key, such as a sub-account id that doesn't exist.
  if (status === 404 || code === "23503") return new NotFound({ message: "Not found." })
  return unavailable()
}

const readJson = (response: HttpClientResponse.HttpClientResponse) =>
  response.text.pipe(Effect.map((text) => {
    if (text === "") return null
    try {
      return JSON.parse(text) as unknown
    } catch {
      return undefined
    }
  }))

export const makePostgrest = (
  project: SupabaseProjectShape,
  token: Redacted.Redacted<string>,
  client: HttpClient.HttpClient,
): PostgrestShape => ({
  request: (request, schema) => {
    let httpRequest = HttpClientRequest.make(request.method)(new URL(`/rest/v1/${request.path}`, project.url)).pipe(
      HttpClientRequest.setHeaders({
        apikey: Redacted.value(project.publishableKey),
        authorization: `Bearer ${Redacted.value(token)}`,
        accept: "application/json",
      }),
      HttpClientRequest.setUrlParams(request.params ?? {}),
    )
    if (request.body !== undefined) {
      httpRequest = httpRequest.pipe(
        HttpClientRequest.bodyJsonUnsafe(request.body),
        HttpClientRequest.setHeader("prefer", "return=representation"),
      )
    }
    return client.execute(httpRequest).pipe(
      Effect.timeout("10 seconds"),
      Effect.mapError(unavailable),
      Effect.flatMap((response) =>
        readJson(response).pipe(
          Effect.mapError(unavailable),
          Effect.flatMap((body) =>
            response.status >= 400
              ? Effect.fail(toPostgrestError(response.status, body))
              : Schema.decodeUnknownEffect(schema)(body).pipe(Effect.mapError(unavailable))
          ),
        )
      ),
    )
  },
})

/**
 * `fetch` looked up on each call, so `FetchHttpClient` never keeps a stale
 * reference (Effect caches the default `Fetch` the first time it's read).
 */
export const liveFetch: typeof globalThis.fetch = Object.assign(
  (input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init),
  { preconnect: (url: string | URL) => globalThis.fetch.preconnect?.(url) },
)
