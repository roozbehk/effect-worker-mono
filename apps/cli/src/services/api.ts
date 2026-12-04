import { Config, Effect, Option, Redacted, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { ApiOriginSchema, DentalApi } from "@repo/contracts/api"
import { CliFailure } from "../errors"
import { checkProfileName, profileName, readProfile, saveProfile, type Profile } from "./credentials"
import { refresh } from "./oauth"

export const DEFAULT_API_URL = "https://api.dentalinsight.app"

/** The shared flags every command takes. */
export interface Target {
  readonly apiUrl: Option.Option<string>
  readonly profile: Option.Option<string>
}

const badOrigin = () =>
  new CliFailure({
    exitCode: 2,
    message: "Pass --api-url or set API_URL to an HTTP(S) origin such as https://api.dentalinsight.app.",
  })

const decodeOrigin = (value: string) =>
  // Use a fixed diagnostic because a rejected URL can contain credentials.
  Schema.decodeUnknownEffect(ApiOriginSchema)(value).pipe(Effect.mapError(badOrigin))

/** The profile name: --profile, then DI_PROFILE, then "default". */
export const resolveProfileName = (target: Target) =>
  (Option.isSome(target.profile) ? Effect.succeed(target.profile.value) : profileName.pipe(
    Effect.orElseSucceed(() => "default"),
  )).pipe(Effect.flatMap(checkProfileName))

/** The API origin: --api-url, then API_URL, then the profile's, then the default. */
export const resolveOrigin = (target: Target, profile?: Profile) =>
  Effect.gen(function* () {
    if (Option.isSome(target.apiUrl)) return yield* decodeOrigin(target.apiUrl.value)
    const env = yield* Config.option(Config.String("API_URL")).pipe(Effect.mapError(badOrigin))
    if (Option.isSome(env)) return yield* decodeOrigin(env.value)
    return yield* decodeOrigin(profile?.apiUrl || DEFAULT_API_URL)
  })

/** Refresh a minute early, so a request never goes out with a token about to lapse. */
const EARLY_MS = 60_000

/**
 * The access token: DENTAL_TOKEN when set (scripts), else the saved
 * profile's, refreshed and saved again when it's about to expire. None when
 * signed out: health still works, and the API's 401 says to sign in.
 */
const resolveToken = (name: string, profile: Profile | undefined) =>
  Effect.gen(function* () {
    const env = yield* Config.option(Config.Redacted("DENTAL_TOKEN")).pipe(
      Effect.orElseSucceed(() => Option.none()),
    )
    if (Option.isSome(env)) return Option.some(Redacted.value(env.value))
    if (!profile) return Option.none<string>()
    if (Date.parse(profile.expiresAt) - EARLY_MS > Date.now()) return Option.some(profile.accessToken)
    const fresh = yield* refresh(profile)
    yield* saveProfile(name, fresh)
    return Option.some(fresh.accessToken)
  })

const withReadRetries = (client: HttpClient.HttpClient) => {
  const reads = client.pipe(HttpClient.retryTransient({ times: 1 }))
  return HttpClient.makeWith(
    (pending: Effect.Effect<HttpClientRequest.HttpClientRequest>) => Effect.flatMap(pending, (request) =>
      (request.method === "GET" ? reads : client).execute(request)),
    Effect.succeed,
  )
}

export const requestApi = <A, E>(
  target: Target,
  request: (client: HttpApiClient.ForApi<typeof DentalApi>) => Effect.Effect<A, E>,
) => Effect.gen(function* () {
  const name = yield* resolveProfileName(target)
  const profile = yield* readProfile(name)
  const baseUrl = yield* resolveOrigin(target, profile)
  // A profile signed in to another API would send its token to the wrong place.
  const token = profile && profile.apiUrl !== baseUrl.origin
    ? yield* Config.option(Config.Redacted("DENTAL_TOKEN")).pipe(
      Effect.map(Option.map(Redacted.value)),
      Effect.orElseSucceed(() => Option.none<string>()),
    )
    : yield* resolveToken(name, profile)
  const client = yield* HttpApiClient.make(DentalApi, {
    baseUrl,
    transformClient: (client) => {
      const retried = withReadRetries(client)
      return Option.isSome(token)
        ? retried.pipe(HttpClient.mapRequest(HttpClientRequest.bearerToken(token.value)))
        : retried
    },
  })
  // Bound retries and response decoding with one deadline for the command.
  return yield* request(client).pipe(Effect.timeout("10 seconds"))
})
