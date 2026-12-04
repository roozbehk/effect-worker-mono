import { Console, Context, Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest, type HttpClientResponse } from "effect/http"
import { CliFailure } from "../errors"
import type { Profile } from "./credentials"

/**
 * Signing in, the way ChatGPT and Claude do: the CLI registers itself with the
 * API's OAuth server, opens the browser at Dental Insight's consent page, and
 * receives the code on a one-off server on 127.0.0.1 (RFC 8252), with PKCE.
 */

export interface BrowserShape {
  readonly open: (url: string) => Effect.Effect<void>
}

const openCommand = () =>
  process.platform === "darwin" ? ["open"] : process.platform === "win32" ? ["cmd", "/c", "start", ""] : ["xdg-open"]

/** Opens a URL in the person's browser. Tests replace it. */
export const Browser = Context.Reference<BrowserShape>("cli/Browser", {
  defaultValue: () => ({
    open: (url) =>
      Effect.sync(() => {
        try {
          Bun.spawn([...openCommand(), url], { stdout: "ignore", stderr: "ignore" })
        } catch {
          // The link is printed too.
        }
      }),
  }),
})

const Metadata = Schema.Struct({
  authorization_endpoint: Schema.String,
  token_endpoint: Schema.String,
  registration_endpoint: Schema.String,
})
const Registration = Schema.Struct({ client_id: Schema.String })
const Tokens = Schema.Struct({
  access_token: Schema.String,
  refresh_token: Schema.String,
  expires_in: Schema.optional(Schema.Number),
})
const OAuthError = Schema.Struct({ error: Schema.String, error_description: Schema.optional(Schema.String) })

const CLIENT_NAME = "Dental Insight CLI"
const LOGIN_TIMEOUT = "5 minutes"

const unavailable = () => new CliFailure({ exitCode: 5, message: "Dental Insight sign-in is unavailable. Try again later." })

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")

const randomToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)))

const challengeFor = (verifier: string) =>
  Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))).pipe(
    Effect.map((digest) => base64url(new Uint8Array(digest))),
  )

/** An OAuth error response, by status. */
class OAuthFailure {
  constructor(readonly status: number, readonly error: string | undefined) {}
}

const decode = <A>(schema: Schema.Decoder<A>) => (response: HttpClientResponse.HttpClientResponse) =>
  response.json.pipe(
    Effect.flatMap((body): Effect.Effect<A, unknown> => {
      if (response.status < 400) return Schema.decodeUnknownEffect(schema)(body)
      const oauth = Schema.decodeUnknownOption(OAuthError)(body)
      return Effect.fail(new OAuthFailure(response.status, oauth._tag === "Some" ? oauth.value.error : undefined))
    }),
  )

const send = <A>(request: HttpClientRequest.HttpClientRequest, schema: Schema.Decoder<A>) =>
  Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient
    const response = yield* http.execute(request)
    return yield* decode(schema)(response)
  }).pipe(Effect.timeout("15 seconds"))

const sameOrigin = (url: string, origin: URL) => {
  try {
    return new URL(url).origin === origin.origin
  } catch {
    return false
  }
}

const toProfile = (apiUrl: URL, clientId: string, tokens: typeof Tokens.Type): Profile => ({
  apiUrl: apiUrl.origin,
  clientId,
  accessToken: tokens.access_token,
  refreshToken: tokens.refresh_token,
  expiresAt: new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000).toISOString(),
})

/** Waits for the browser to come back to http://127.0.0.1:<port>/callback. */
const loopback = Effect.acquireRelease(
  Effect.sync(() => {
    let settle: (params: URLSearchParams) => void = () => {}
    const callback = new Promise<URLSearchParams>((resolve) => (settle = resolve))
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const url = new URL(request.url)
        if (url.pathname !== "/callback") return new Response("Not found", { status: 404 })
        settle(url.searchParams)
        const ok = url.searchParams.has("code")
        return new Response(
          `<!doctype html><meta charset="utf-8"><title>Dental Insight</title>` +
            `<body style="font:16px system-ui;display:grid;place-items:center;height:90vh">` +
            `<p>${ok ? "Signed in. You can close this tab and go back to the terminal." : "Sign-in didn't finish. Go back to the terminal."}</p>`,
          { headers: { "content-type": "text/html; charset=utf-8" } },
        )
      },
    })
    return { redirectUri: `http://127.0.0.1:${server.port}/callback`, callback, server }
  }),
  ({ server }) => Effect.promise(() => server.stop(true)),
)

/** Signs in through the browser and returns the profile to save. */
export const login = (apiUrl: URL) =>
  Effect.scoped(Effect.gen(function* () {
    const metadata = yield* send(HttpClientRequest.get(new URL("/.well-known/oauth-authorization-server", apiUrl)), Metadata)
    // Never send the person, or the code, anywhere but the API's own origin.
    if (![metadata.authorization_endpoint, metadata.token_endpoint, metadata.registration_endpoint].every((url) =>
      sameOrigin(url, apiUrl)
    )) {
      return yield* new CliFailure({ exitCode: 1, message: "The API's sign-in settings point somewhere else. Check --api-url." })
    }

    const { redirectUri, callback } = yield* loopback
    const { client_id } = yield* send(
      HttpClientRequest.post(metadata.registration_endpoint).pipe(HttpClientRequest.bodyJsonUnsafe({
        client_name: CLIENT_NAME,
        redirect_uris: [redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      })),
      Registration,
    )

    const verifier = randomToken()
    const state = randomToken()
    const authorize = new URL(metadata.authorization_endpoint)
    for (const [key, value] of Object.entries({
      response_type: "code",
      client_id,
      redirect_uri: redirectUri,
      code_challenge: yield* challengeFor(verifier),
      code_challenge_method: "S256",
      state,
      scope: "email profile",
    })) authorize.searchParams.set(key, value)

    yield* Console.error(`Opening your browser to sign in. If it doesn't open, visit:\n\n  ${authorize.href}\n`)
    yield* Effect.flatMap(Browser, (browser) => browser.open(authorize.href))

    const params = yield* Effect.promise(() => callback).pipe(
      Effect.timeoutOrElse({
        duration: LOGIN_TIMEOUT,
        orElse: () => Effect.fail(new CliFailure({ exitCode: 3, message: "Sign-in timed out. Run `dental login` again." })),
      }),
    )
    if (params.get("state") !== state) {
      return yield* new CliFailure({ exitCode: 3, message: "Sign-in didn't match this request. Run `dental login` again." })
    }
    const code = params.get("code")
    if (!code) {
      return yield* new CliFailure({
        exitCode: 3,
        message: params.get("error") === "access_denied" ? "Sign-in was cancelled." : "Sign-in didn't finish. Run `dental login` again.",
      })
    }

    const tokens = yield* send(
      HttpClientRequest.post(metadata.token_endpoint).pipe(HttpClientRequest.bodyUrlParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id,
        code_verifier: verifier,
      })),
      Tokens,
    )
    return toProfile(apiUrl, client_id, tokens)
  })).pipe(
    Effect.catch((error) => Effect.fail(error instanceof CliFailure ? error : unavailable())),
  )

/** A fresh access token for a saved profile. Refresh tokens rotate, so save the result. */
export const refresh = (profile: Profile) =>
  send(
    HttpClientRequest.post(new URL("/oauth/token", profile.apiUrl)).pipe(HttpClientRequest.bodyUrlParams({
      grant_type: "refresh_token",
      refresh_token: profile.refreshToken,
      client_id: profile.clientId,
    })),
    Tokens,
  ).pipe(
    Effect.map((tokens) => toProfile(new URL(profile.apiUrl), profile.clientId, tokens)),
    Effect.catch((error) =>
      Effect.fail(
        error instanceof OAuthFailure && error.status < 500
          ? new CliFailure({ exitCode: 3, message: "Your sign-in expired or was disconnected. Run `dental login`." })
          : unavailable(),
      )
    ),
  )
