import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { BunServices } from "@effect/platform-bun"
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Cause, ConfigProvider, Effect, Exit, Runtime } from "effect"
import { FetchHttpClient } from "effect/http"
import { TestConsole } from "effect/testing"
import { runCli } from "../src/program"
import { parse, serialize } from "../src/services/credentials"
import { Browser } from "../src/services/oauth"

const origin = "https://api.dentalinsight.test"
const me = {
  user: { id: "u1", email: "owner@acme.test" }, app: { clientId: "client-1", name: "Dental Insight CLI" },
  agency: { id: "a1", name: "Acme Dental" }, role: "owner", access: "read_write",
}

let dir = ""
let file = ""
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "di-cli-"))
  file = join(dir, ".di", "token")
})
afterEach(() => rm(dir, { recursive: true, force: true }))

interface Seen { method: string; path: string; auth: string | null; body: string }

/** The API's OAuth server and /v1, as api.dentalinsight.app answers. */
const fakeApi = (options: { refresh?: "ok" | "invalid"; metadataOrigin?: string } = {}) => {
  const seen: Seen[] = []
  const state = { challenge: "", redirect: "", tokens: 0 }
  const fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const body = await request.text()
    seen.push({ method: request.method, path: url.pathname, auth: request.headers.get("authorization"), body })
    const at = options.metadataOrigin ?? origin
    if (url.pathname === "/.well-known/oauth-authorization-server") {
      return Response.json({
        issuer: at, authorization_endpoint: `${at}/oauth/authorize`,
        token_endpoint: `${at}/oauth/token`, registration_endpoint: `${at}/oauth/register`,
      })
    }
    if (url.pathname === "/oauth/register") {
      state.redirect = JSON.parse(body).redirect_uris[0]
      return Response.json({ client_id: "client-1" }, { status: 201 })
    }
    if (url.pathname === "/oauth/token") {
      const form = new URLSearchParams(body)
      if (form.get("grant_type") === "refresh_token" && options.refresh === "invalid") {
        return Response.json({ error: "invalid_grant", error_description: "Refresh token revoked" }, { status: 400 })
      }
      if (form.get("grant_type") === "refresh_token") {
        return Response.json({ access_token: "access-refreshed", refresh_token: "refresh-rotated", expires_in: 3600 })
      }
      state.tokens++
      return Response.json({ access_token: `access-${state.tokens}`, refresh_token: `refresh-${state.tokens}`, expires_in: 3600 })
    }
    if (url.pathname === "/v1/me") return Response.json(me)
    return new Response(null, { status: 404 })
  }, { preconnect: () => {} })
  return { fetch, seen, state }
}

/** Plays the person: reads the authorize URL, "approves", and hits the loopback callback. */
const approvingBrowser = (opened: string[], tamper?: (params: URLSearchParams) => void) => ({
  open: (url: string) =>
    Effect.promise(async () => {
      opened.push(url)
      const authorize = new URL(url)
      const callback = new URL(authorize.searchParams.get("redirect_uri")!)
      callback.searchParams.set("code", "code-1")
      callback.searchParams.set("state", authorize.searchParams.get("state")!)
      tamper?.(callback.searchParams)
      await globalThis.fetch(callback)
    }),
})

const invoke = (
  args: ReadonlyArray<string>,
  api: ReturnType<typeof fakeApi>,
  options: { env?: Record<string, string>; browser?: ReturnType<typeof approvingBrowser> } = {},
) =>
  Effect.runPromise(Effect.gen(function* () {
    const exit = yield* Effect.exit(runCli(args))
    return {
      code: Exit.isSuccess(exit) ? 0 : Runtime.getErrorExitCode(Cause.squash(exit.cause)),
      stdout: yield* TestConsole.logLines,
      stderr: yield* TestConsole.errorLines,
    }
  }).pipe(
    Effect.provide([BunServices.layer, TestConsole.layer]),
    Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ API_URL: origin, DI_TOKEN_FILE: file, ...options.env }))),
    Effect.provideService(FetchHttpClient.Fetch, api.fetch as typeof globalThis.fetch),
    Effect.provideService(Browser, options.browser ?? approvingBrowser([])),
  ))

const base64url = (bytes: ArrayBuffer) =>
  Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")

describe("dental login", () => {
  it("signs in through the browser with PKCE and saves the token, readable only by you", async () => {
    const api = fakeApi()
    const opened: string[] = []
    const result = await invoke(["login"], api, { browser: approvingBrowser(opened) })
    expect(result.code).toBe(0)
    expect(result.stdout.join("\n")).toContain("Signed in.")

    const authorize = new URL(opened[0]!)
    expect(authorize.origin + authorize.pathname).toBe(`${origin}/oauth/authorize`)
    expect(authorize.searchParams.get("code_challenge_method")).toBe("S256")
    expect(authorize.searchParams.get("redirect_uri")).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/)

    const exchange = new URLSearchParams(api.seen.find((s) => s.path === "/oauth/token")!.body)
    expect(exchange.get("code")).toBe("code-1")
    const challenge = base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(exchange.get("code_verifier")!)))
    expect(challenge).toBe(authorize.searchParams.get("code_challenge")!)

    const saved = parse(await readFile(file, "utf8")).get("default")!
    expect(Object.fromEntries(saved)).toMatchObject({
      api_url: origin, client_id: "client-1", access_token: "access-1", refresh_token: "refresh-1",
    })
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    expect((await stat(join(dir, ".di"))).mode & 0o777).toBe(0o700)
  })

  it("keeps profiles apart", async () => {
    const api = fakeApi()
    await invoke(["login"], api)
    await invoke(["login", "--profile", "staging"], api)
    expect([...parse(await readFile(file, "utf8")).keys()]).toEqual(["default", "staging"])
  })

  it("refuses a callback whose state doesn't match", async () => {
    const api = fakeApi()
    const result = await invoke(["login"], api, {
      browser: approvingBrowser([], (params) => params.set("state", "forged")),
    })
    expect(result.code).toBe(3)
    expect(api.seen.some((s) => s.path === "/oauth/token")).toBe(false)
    await expect(stat(file)).rejects.toThrow()
  })

  it("reports a cancelled consent", async () => {
    const api = fakeApi()
    const result = await invoke(["login"], api, {
      browser: approvingBrowser([], (params) => {
        params.delete("code")
        params.set("error", "access_denied")
      }),
    })
    expect(result.code).toBe(3)
    expect(result.stderr.join("\n")).toContain("Sign-in was cancelled.")
  })

  it("never follows sign-in settings that point to another site", async () => {
    const api = fakeApi({ metadataOrigin: "https://evil.test" })
    const opened: string[] = []
    const result = await invoke(["login"], api, { browser: approvingBrowser(opened) })
    expect(result.code).toBe(1)
    expect(opened).toEqual([])
  })
})

const savedProfile = async (overrides: Record<string, string> = {}) => {
  await invoke(["login"], fakeApi())
  const sections = parse(await readFile(file, "utf8"))
  for (const [key, value] of Object.entries(overrides)) sections.get("default")!.set(key, value)
  await writeFile(file, serialize(sections), { mode: 0o600 })
}

describe("using the saved token", () => {
  it("sends the saved token", async () => {
    await savedProfile()
    const api = fakeApi()
    const result = await invoke(["whoami"], api)
    expect(result.code).toBe(0)
    expect(api.seen.find((s) => s.path === "/v1/me")?.auth).toBe("Bearer access-1")
  })

  it("refreshes an expiring token first and saves the rotated one", async () => {
    await savedProfile({ expires_at: new Date(Date.now() + 10_000).toISOString() })
    const api = fakeApi({ refresh: "ok" })
    const result = await invoke(["whoami"], api)
    expect(result.code).toBe(0)
    const refreshForm = new URLSearchParams(api.seen.find((s) => s.path === "/oauth/token")!.body)
    expect(refreshForm.get("refresh_token")).toBe("refresh-1")
    expect(api.seen.find((s) => s.path === "/v1/me")?.auth).toBe("Bearer access-refreshed")
    const saved = parse(await readFile(file, "utf8")).get("default")!
    expect(saved.get("refresh_token")).toBe("refresh-rotated")
    expect(Date.parse(saved.get("expires_at")!)).toBeGreaterThan(Date.now() + 60 * 60_000 - 5_000)
  })

  it("says to sign in again when the refresh is refused", async () => {
    await savedProfile({ expires_at: new Date(Date.now() - 1000).toISOString() })
    const result = await invoke(["whoami"], fakeApi({ refresh: "invalid" }))
    expect(result.code).toBe(3)
    expect(result.stderr.join("\n")).toContain("dental login")
  })

  it("prefers DENTAL_TOKEN, and never sends a profile's token to another API", async () => {
    await savedProfile()
    const api = fakeApi()
    await invoke(["whoami"], api, { env: { DENTAL_TOKEN: "script-token" } })
    expect(api.seen.find((s) => s.path === "/v1/me")?.auth).toBe("Bearer script-token")

    const other = fakeApi()
    await invoke(["whoami", "--api-url", "https://other.test"], other)
    expect(other.seen.find((s) => s.path === "/v1/me")?.auth).toBeNull()
  })

  it("logout forgets only that profile", async () => {
    await savedProfile()
    const result = await invoke(["logout"], fakeApi())
    expect(result.stdout.join("\n")).toContain("Signed out of [default]")
    await expect(stat(file)).rejects.toThrow()
    const again = await invoke(["logout"], fakeApi())
    expect(again.stdout.join("\n")).toContain("No sign-in saved")
  })
})
