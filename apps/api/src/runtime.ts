import { Worker } from "@repo/cloudflare"
import { DentalApi } from "@repo/contracts/api"
import {
  bearerChallenge,
  liveFetch,
  makeTokenVerifier,
  resourceMetadata,
  resourceMetadataUrl,
  SupabaseProject,
  TokenVerifier,
  type SupabaseProjectShape,
} from "@repo/supabase"
import { Effect, Layer } from "effect"
import { FetchHttpClient, HttpRouter, HttpServer, HttpServerResponse } from "effect/http"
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
}

/** The routes, built once per isolate. Every endpoint but health checks the bearer token. */
export const makeApp = (options: ApiOptions) => {
  const resource = new URL("/", options.publicUrl)
  const metadataRoute = HttpRouter.add(
    "GET",
    resourceMetadataUrl(resource).pathname as `/${string}`,
    HttpServerResponse.jsonUnsafe(resourceMetadata({ resource, supabaseUrl: options.project.url }), {
      headers: { "access-control-allow-origin": "*" },
    }),
  )

  const api = HttpApiBuilder.layer(DentalApi, { openapiPath: "/v1/openapi.json" }).pipe(
    Layer.provide([HealthGroupLive, MeGroupLive, SubAccountsGroupLive, TasksGroupLive, AutomationsGroupLive, BillingGroupLive]),
    Layer.provide(AuthorizationLive),
    Layer.provide(HttpApiMiddleware.layerProblemDetails()),
  )

  return Layer.mergeAll(api, metadataRoute).pipe(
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
