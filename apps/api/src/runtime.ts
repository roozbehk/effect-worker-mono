import { Worker } from "@repo/cloudflare"
import { DentalApi } from "@repo/contracts/api"
import {
  AUTHORIZATION_SERVER_PATHS,
  bearerChallenge,
  makeAuthorizationServer,
  liveFetch,
  makeTokenVerifier,
  resourceMetadata,
  resourceMetadataUrl,
  SupabaseProject,
  TokenVerifier,
  type SupabaseProjectShape,
} from "@repo/supabase"
import { Effect, Layer } from "effect"
import { FetchHttpClient, HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http"
import { HttpApiBuilder, HttpApiMiddleware } from "effect/http-api"
import { AutomationsGroupLive } from "@/handlers/automations"
import { BillingGroupLive } from "@/handlers/billing"
import { HealthGroupLive } from "@/handlers/health"
import { MeGroupLive } from "@/handlers/me"
import { SubAccountsGroupLive } from "@/handlers/sub-accounts"
import { TasksGroupLive } from "@/handlers/tasks"
import { AuthorizationLive } from "@/services/auth"

export interface ApiOptions {
  readonly project: SupabaseProjectShape
  /** This API's public origin, such as https://api.dentalinsight.app. */
  readonly publicUrl: URL
  /** Replaces token verification (tests). */
  readonly verifier?: Layer.Layer<TokenVerifier> | undefined
  /** Replaces the fetch used to reach Supabase Auth (tests). */
  readonly oauthFetch?: typeof globalThis.fetch | undefined
}

/** The routes, built once per isolate. Every endpoint but health checks the bearer token. */
export const makeApp = (options: ApiOptions) => {
  const resource = new URL("/", options.publicUrl)
  const metadataRoute = HttpRouter.add(
    "GET",
    resourceMetadataUrl(resource).pathname as `/${string}`,
    HttpServerResponse.jsonUnsafe(resourceMetadata({ resource }), {
      headers: { "access-control-allow-origin": "*" },
    }),
  )

  // OAuth on this origin, forwarded to Supabase Auth (see @repo/supabase authorization-server).
  const oauth = makeAuthorizationServer({ issuer: resource, supabaseUrl: options.project.url, fetch: options.oauthFetch })
  const oauthHandler = HttpServerRequest.HttpServerRequest.pipe(
    Effect.flatMap((request) => HttpServerRequest.toWeb(request)),
    Effect.flatMap((request) => Effect.promise(() => oauth.handle(request))),
    Effect.map(HttpServerResponse.fromWeb),
    Effect.orElseSucceed(() => HttpServerResponse.empty({ status: 400 })),
  )
  const [first, ...rest] = AUTHORIZATION_SERVER_PATHS.flatMap((path) =>
    (["GET", "POST", "OPTIONS"] as const).map((method) => HttpRouter.add(method, path, oauthHandler))
  )
  const oauthRoutes = Layer.mergeAll(first!, ...rest)

  const api = HttpApiBuilder.layer(DentalApi, { openapiPath: "/v1/openapi.json" }).pipe(
    Layer.provide([HealthGroupLive, MeGroupLive, SubAccountsGroupLive, TasksGroupLive, AutomationsGroupLive, BillingGroupLive]),
    Layer.provide(AuthorizationLive),
    Layer.provide(HttpApiMiddleware.layerProblemDetails()),
  )

  return Layer.mergeAll(api, metadataRoute, oauthRoutes).pipe(
    Layer.provide(options.verifier ?? Layer.succeed(TokenVerifier, makeTokenVerifier(options.project.url))),
    Layer.provide(Layer.succeed(SupabaseProject, options.project)),
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(Layer.succeed(FetchHttpClient.Fetch, liveFetch)),
    Layer.provide(HttpServer.layerServices),
  )
}

export const makeWorker = (options: ApiOptions) => {
  const challenge = bearerChallenge(new URL("/", options.publicUrl))
  return Worker.make(
    HttpRouter.toHttpEffect(makeApp(options)).pipe(
      // OAuth clients find the authorization server from a 401's challenge (RFC 9728).
      Effect.map((fetch) => ({
        fetch: fetch.pipe(Effect.map((response) =>
          response.status === 401 ? HttpServerResponse.setHeader(response, "www-authenticate", challenge) : response
        )),
      })),
    ),
  )
}
