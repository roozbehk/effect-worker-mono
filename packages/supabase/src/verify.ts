/**
 * Verifies a Supabase access token from a connected app.
 *
 * Supabase signs access tokens with the project's asymmetric key and publishes
 * the public half at `/auth/v1/.well-known/jwks.json`. A token from an OAuth
 * client carries a `client_id` claim; the app's own sessions don't, and are
 * refused here because they hold the person's full rights.
 *
 * Verifying is a courtesy check that turns a bad token into a clear 401:
 * Supabase verifies the token again on every query, and the database decides
 * what it may reach.
 *
 * @module
 */
import { Caller, type CallerShape, Unauthorized, UpstreamUnavailable } from "@repo/domain"
import { Context, Effect, Option, Redacted, Schema } from "effect"
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from "jose"
import { authIssuer } from "./project"

const ConnectedAppClaims = Schema.Struct({
  sub: Schema.NonEmptyString,
  role: Schema.Literal("authenticated"),
  client_id: Schema.NonEmptyString,
  email: Schema.optional(Schema.String),
})

export interface TokenVerifierShape {
  readonly verify: (token: string) => Effect.Effect<CallerShape, Unauthorized | UpstreamUnavailable>
}

export class TokenVerifier extends Context.Service<TokenVerifier, TokenVerifierShape>()(
  "@repo/supabase/TokenVerifier",
) {}

export const invalidToken = () =>
  new Unauthorized({ message: "Sign in again: the access token is missing, expired or invalid." })

const notAConnectedApp = () =>
  new Unauthorized({ message: "Use a token from a connected app. Connect one at Settings › Connected apps in Dental Insight." })

// A key set that can't be fetched or read is our outage, not a bad token.
const outageCodes = new Set(["ERR_JWKS_TIMEOUT", "ERR_JWKS_INVALID", "ERR_JOSE_GENERIC"])
const isKeySetOutage = (error: unknown) => !(error instanceof errors.JOSEError) || outageCodes.has(error.code)

/**
 * A verifier for the project at `url`. The key set is fetched on first use and
 * cached in the isolate, and fetched again when a token names an unknown key.
 */
export const makeTokenVerifier = (url: URL, options?: { readonly keys?: JWTVerifyGetKey }): TokenVerifierShape => {
  const keys = options?.keys ?? createRemoteJWKSet(new URL("/auth/v1/.well-known/jwks.json", url), {
    timeoutDuration: 5_000,
    cooldownDuration: 30_000,
    cacheMaxAge: 10 * 60_000,
  })
  const issuer = authIssuer(url)

  return {
    verify: (token) =>
      Effect.tryPromise({
        try: () => jwtVerify(token, keys, { issuer, audience: "authenticated", algorithms: ["ES256", "RS256"] }),
        catch: (error) =>
          isKeySetOutage(error)
            ? new UpstreamUnavailable({ message: "Dental Insight sign-in is unavailable. Try again shortly." })
            : invalidToken(),
      }).pipe(
        Effect.flatMap(({ payload }) =>
          Schema.decodeUnknownEffect(ConnectedAppClaims)(payload).pipe(Effect.mapError(notAConnectedApp))
        ),
        Effect.map((claims) => ({
          userId: claims.sub,
          email: claims.email ?? "",
          clientId: claims.client_id,
          token: Redacted.make(token),
        })),
      ),
  }
}

/** The token from an `Authorization: Bearer <token>` header, if there is one. */
export const bearerToken = (authorization: string | undefined): Option.Option<string> => {
  const match = /^Bearer\s+([A-Za-z0-9._~+/-]+=*)\s*$/i.exec(authorization ?? "")
  return match?.[1] ? Option.some(match[1]) : Option.none()
}

/** Verifies `token` and returns the caller, for building a `Caller` service. */
export const verifyCaller = (token: string) =>
  TokenVerifier.use((verifier) => verifier.verify(token)).pipe(Effect.map((caller) => Caller.of(caller)))
