import { DentalApi } from "@repo/contracts/api"
import { liveFetch } from "@repo/supabase"
import { Caller } from "@repo/domain"
import { Context, Effect, Layer, Redacted, Schema } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { HttpApiClient } from "effect/http-api"

export type DentalClient = HttpApiClient.ForApi<typeof DentalApi>

export interface ApiConnection {
  /** The API's origin. With a service binding the host is only a label. */
  readonly baseUrl: URL
  /** The `API` service binding's fetch in production; global fetch locally. */
  readonly fetch?: typeof globalThis.fetch | undefined
}

/** Calls the API as the request's caller, forwarding their bearer token. */
export class ApiCaller extends Context.Service<ApiCaller, {
  readonly call: <A, E>(f: (api: DentalClient) => Effect.Effect<A, E>) => Effect.Effect<A, ToolError, Caller>
}>()("mcp/ApiCaller") {}

/** A tool failure with a message that is safe to show the model and the person. */
export class ToolError extends Schema.TaggedError<ToolError>()("ToolError", { message: Schema.String }) {}

const unavailable = () => new ToolError({ message: "Dental Insight is unavailable. Try again shortly." })

const ApiErrorBody = Schema.Struct({
  _tag: Schema.Literals(["Unauthorized", "Forbidden", "NotFound", "UpstreamUnavailable"]),
  message: Schema.String,
})

/** The API's own messages are written for callers; anything else becomes a generic outage. */
export const toToolError = (error: unknown) => {
  const decoded = Schema.decodeUnknownOption(ApiErrorBody)(error)
  return decoded._tag === "Some" ? new ToolError({ message: decoded.value.message }) : unavailable()
}

export const makeApiCaller = (connection: ApiConnection) =>
  Layer.effect(ApiCaller, Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient
    return ApiCaller.of({
      call: (f) =>
        Effect.gen(function* () {
          const caller = yield* Caller
          const api = yield* HttpApiClient.make(DentalApi, {
            baseUrl: connection.baseUrl,
            transformClient: HttpClient.mapRequest(HttpClientRequest.bearerToken(Redacted.value(caller.token))),
          })
          return yield* f(api)
        }).pipe(
          Effect.provideService(HttpClient.HttpClient, http),
          Effect.provideService(FetchHttpClient.Fetch, connection.fetch ?? liveFetch),
          Effect.timeout("10 seconds"),
          Effect.mapError(toToolError),
        ),
    })
  })).pipe(
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(Layer.succeed(FetchHttpClient.RequestInit, { redirect: "manual" })),
  )
