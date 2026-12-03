import { describe, expect, test } from "bun:test"
import { Effect, Exit, Option, Redacted } from "effect"
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose"
import { bearerToken, makeTokenVerifier } from "../src"

const url = new URL("https://project.supabase.test")
const issuer = "https://project.supabase.test/auth/v1"
const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true })
const jwk = { ...(await exportJWK(publicKey)), kid: "key-1", alg: "ES256", use: "sig" }
const keys = createLocalJWKSet({ keys: [jwk] })

const sign = (claims: Record<string, unknown>, options: { issuer?: string; expires?: string; key?: CryptoKey } = {}) =>
  new SignJWT({ role: "authenticated", email: "owner@test.local", ...claims })
    .setProtectedHeader({ alg: "ES256", kid: "key-1" })
    .setSubject("user-1")
    .setAudience("authenticated")
    .setIssuer(options.issuer ?? issuer)
    .setIssuedAt()
    .setExpirationTime(options.expires ?? "1h")
    .sign(options.key ?? privateKey)

const verify = (token: string, verifier = makeTokenVerifier(url, { keys })) =>
  Effect.runPromiseExit(verifier.verify(token))

const failureTag = (exit: Exit.Exit<unknown, { readonly _tag: string }>) =>
  Exit.isFailure(exit) && exit.cause.reasons[0]?._tag === "Fail" ? exit.cause.reasons[0].error._tag : "none"

describe("makeTokenVerifier", () => {
  test("returns the caller of a connected app's token", async () => {
    const token = await sign({ client_id: "client-1" })
    const exit = await verify(token)
    expect(Exit.isSuccess(exit)).toBe(true)
    if (Exit.isSuccess(exit)) {
      expect(exit.value).toMatchObject({ userId: "user-1", email: "owner@test.local", clientId: "client-1" })
      expect(Redacted.value(exit.value.token)).toBe(token)
    }
  })

  test("refuses the app's own sessions, which carry no client_id", async () => {
    expect(failureTag(await verify(await sign({})))).toBe("Unauthorized")
  })

  test("refuses expired tokens, other issuers, other keys and anon tokens", async () => {
    const other = await generateKeyPair("ES256")
    const tokens = await Promise.all([
      sign({ client_id: "client-1" }, { expires: "-1m" }),
      sign({ client_id: "client-1" }, { issuer: "https://other.supabase.test/auth/v1" }),
      sign({ client_id: "client-1" }, { key: other.privateKey }),
      sign({ client_id: "client-1", role: "anon" }),
    ])
    for (const token of tokens) expect(failureTag(await verify(token))).toBe("Unauthorized")
    expect(failureTag(await verify("not-a-jwt"))).toBe("Unauthorized")
  })

  test("fetches the project's key set, and reports an unreachable one as an outage", async () => {
    let up = true
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (request) =>
        new URL(request.url).pathname === "/auth/v1/.well-known/jwks.json" && up
          ? Response.json({ keys: [jwk] })
          : new Response("down", { status: 500 }),
    })
    try {
      const local = new URL(server.url.origin)
      const token = await new SignJWT({ role: "authenticated", client_id: "client-1" })
        .setProtectedHeader({ alg: "ES256", kid: "key-1" })
        .setSubject("user-1").setAudience("authenticated").setIssuer(`${server.url.origin}/auth/v1`)
        .setExpirationTime("1h").sign(privateKey)
      expect(Exit.isSuccess(await verify(token, makeTokenVerifier(local)))).toBe(true)
      up = false
      expect(failureTag(await verify(token, makeTokenVerifier(local)))).toBe("UpstreamUnavailable")
    } finally {
      await server.stop(true)
    }
  })
})

describe("bearerToken", () => {
  test("reads a bearer header and nothing else", () => {
    expect(Option.getOrUndefined(bearerToken("Bearer abc.def-ghi_jkl"))).toBe("abc.def-ghi_jkl")
    for (const header of [undefined, "", "Basic abc", "Bearer", "Bearer a b"]) {
      expect(bearerToken(header)._tag).toBe("None")
    }
  })
})
