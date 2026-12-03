import { Authorization } from "@repo/contracts/api"
import { Caller } from "@repo/domain"
import { TokenVerifier } from "@repo/supabase"
import { Effect, Layer, Redacted } from "effect"

/** Verifies the bearer token and provides the caller to the endpoint. */
export const AuthorizationLive = Layer.effect(
  Authorization,
  Effect.gen(function* () {
    const verifier = yield* TokenVerifier
    return Authorization.of({
      bearer: (httpEffect, { credential }) =>
        verifier.verify(Redacted.value(credential)).pipe(
          Effect.flatMap((caller) => Effect.provideService(httpEffect, Caller, caller)),
        ),
    })
  }),
)
