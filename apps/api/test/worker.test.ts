import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { Redacted } from "effect"
import { exportJWK, generateKeyPair, SignJWT } from "jose"
import { makeWorker } from "../src/runtime"

const ctx = { waitUntil: (_: Promise<unknown>) => undefined, passThroughOnException: () => undefined }
const agencyId = "00000000-0000-4000-b000-000000000001"
const taskId = "00000000-0000-4000-c000-000000000001"

const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true })
const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "ES256", use: "sig" }

interface Seen { method: string; path: string; search: URLSearchParams; auth: string | null; body: unknown }
let seen: Seen[] = []
let access: "read" | "read_write" = "read_write"
let revoked = false

const task = (overrides: Record<string, unknown> = {}) => ({
  id: taskId, title: "Write a recall email", brief: "For the spring push", status: "idea",
  sub_account_id: null, result: null, error: null, run_count: 0, last_run_at: null, completed_at: null,
  created_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-02T00:00:00Z", ...overrides,
})

// A fake Supabase: Auth's key set and the PostgREST answers the gate would give.
const supabase = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === "/auth/v1/.well-known/jwks.json") return Response.json({ keys: [jwk] })
    const path = url.pathname.replace("/rest/v1/", "")
    const text = await request.text()
    seen.push({ method: request.method, path, search: url.searchParams, auth: request.headers.get("authorization"), body: text ? JSON.parse(text) : undefined })
    if (revoked) return Response.json({ code: "app_access_revoked", message: "This app is no longer connected to Dental Insight." }, { status: 403 })
    if (path === "rpc/oauth_current_grant") {
      return Response.json([{ client_id: "claude", client_name: "Claude", agency_id: agencyId, agency_name: "Acme Dental", access, role: "owner" }])
    }
    if (path === "tasks" && request.method === "GET") {
      if (url.searchParams.get("id") === `eq.${taskId}`) return Response.json([task()])
      if (url.searchParams.get("id")) return Response.json([])
      return Response.json([task(), task({ id: "00000000-0000-4000-c000-000000000002" }), task({ id: "00000000-0000-4000-c000-000000000003" })])
    }
    if (path === "tasks" && request.method === "POST") return Response.json([task(JSON.parse(text))], { status: 201 })
    if (path === "tasks" && request.method === "PATCH") return Response.json([task(JSON.parse(text))])
    if (path === "sub_accounts") return Response.json([{ id: "s1", name: "Smile Center", slug: "smile-center", industry: "dental", timezone: "America/Toronto", created_at: "2027-01-01T00:00:00Z" }])
    return Response.json({ code: "app_not_allowed", message: "Connected apps can't do this." }, { status: 403 })
  },
})

const supabaseUrl = new URL(supabase.url.origin)
const worker = makeWorker({
  project: { url: supabaseUrl, publishableKey: Redacted.make("sb_publishable_test") },
  publicUrl: new URL("https://api.dentalinsight.test"),
})

const sign = (claims: Record<string, unknown> = { client_id: "claude" }) =>
  new SignJWT({ role: "authenticated", email: "owner@acme.test", ...claims })
    .setProtectedHeader({ alg: "ES256", kid: "k1" })
    .setSubject("user-1").setAudience("authenticated").setIssuer(`${supabase.url.origin}/auth/v1`)
    .setExpirationTime("1h").sign(privateKey)

let token = ""
beforeAll(async () => { token = await sign() })
afterAll(() => supabase.stop(true))

const call = (path: string, init: RequestInit & { token?: string | null } = {}) => {
  const headers = new Headers(init.headers)
  const bearer = init.token === undefined ? token : init.token
  if (bearer) headers.set("authorization", `Bearer ${bearer}`)
  if (init.body) headers.set("content-type", "application/json")
  seen = []
  return worker.fetch(new Request(new URL(path, "https://api.dentalinsight.test"), { ...init, headers }), {}, ctx)
}

describe("without a token", () => {
  test("health and OpenAPI are public; everything else is a 401 that points to the authorization server", async () => {
    expect((await call("/v1/health", { token: null })).status).toBe(200)
    const spec = await (await call("/v1/openapi.json", { token: null })).json() as { paths: Record<string, unknown>; components: { securitySchemes: unknown } }
    expect(Object.keys(spec.paths)).toContain("/v1/tasks/{id}/status")
    expect(JSON.stringify(spec.components.securitySchemes)).toContain("bearer")

    const response = await call("/v1/me", { token: null })
    expect(response.status).toBe(401)
    expect(response.headers.get("www-authenticate"))
      .toBe('Bearer realm="Dental Insight", resource_metadata="https://api.dentalinsight.test/.well-known/oauth-protected-resource"')

    const metadata = await (await call("/.well-known/oauth-protected-resource", { token: null })).json()
    expect(metadata).toMatchObject({ resource: "https://api.dentalinsight.test", authorization_servers: ["https://api.dentalinsight.test"] })
    const as = await (await call("/.well-known/oauth-authorization-server", { token: null })).json() as Record<string, unknown>
    expect(as.issuer).toBe("https://api.dentalinsight.test")
    expect(JSON.stringify(as)).not.toContain(supabase.url.host)
  })

  test("refuses the app's own sessions and forged tokens before reaching Supabase", async () => {
    for (const bad of [await sign({}), "not.a.jwt"]) {
      const response = await call("/v1/tasks", { token: bad })
      expect(response.status).toBe(401)
      expect(seen).toEqual([])
    }
  })
})

describe("with a connected app's token", () => {
  test("/me reports the grant, querying as the caller", async () => {
    const response = await call("/v1/me")
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      user: { id: "user-1", email: "owner@acme.test" },
      app: { clientId: "claude", name: "Claude" },
      agency: { id: agencyId, name: "Acme Dental" },
      role: "owner",
      access: "read_write",
    })
    expect(seen[0]?.auth).toBe(`Bearer ${token}`)
  })

  test("lists tasks a page at a time", async () => {
    const response = await call("/v1/tasks?limit=2&status=idea")
    const page = await response.json() as { items: Array<{ id: string; subAccountId: unknown }>; hasMore: boolean; nextOffset: number }
    expect(response.status).toBe(200)
    expect(page.items).toHaveLength(2)
    expect(page).toMatchObject({ hasMore: true, nextOffset: 2 })
    expect(seen[0]?.search.get("limit")).toBe("3")
    expect(seen[0]?.search.get("status")).toBe("eq.idea")
    expect((await call("/v1/tasks?limit=500")).status).toBe(400)
  })

  test("404s a missing task and 400s a bad id", async () => {
    expect((await call("/v1/tasks/00000000-0000-4000-c000-00000000ffff")).status).toBe(404)
    expect((await call("/v1/tasks/nope")).status).toBe(400)
    expect(seen).toEqual([])
  })

  test("adds an idea in the grant's agency", async () => {
    const response = await call("/v1/tasks", { method: "POST", body: JSON.stringify({ title: "New idea", brief: "Details" }) })
    expect(response.status).toBe(200)
    const insert = seen.find((s) => s.method === "POST" && s.path === "tasks")
    expect(insert?.body).toEqual({ agency_id: agencyId, sub_account_id: null, title: "New idea", brief: "Details" })
  })

  test("sets only idea, completed or discarded, and never touches a queued or running task", async () => {
    expect((await call(`/v1/tasks/${taskId}/status`, { method: "POST", body: JSON.stringify({ status: "queued" }) })).status).toBe(400)
    const response = await call(`/v1/tasks/${taskId}/status`, { method: "POST", body: JSON.stringify({ status: "completed" }) })
    expect(response.status).toBe(200)
    const update = seen.find((s) => s.method === "PATCH")
    expect(update?.body).toEqual({ status: "completed" })
    expect(update?.search.get("status")).toBe("in.(idea,review,completed,failed,discarded)")
  })

  test("validates task text against the database's limits", async () => {
    for (const body of [{ title: "", brief: "x" }, { title: "x".repeat(121), brief: "x" }, { title: " padded ", brief: "x" }]) {
      expect((await call("/v1/tasks", { method: "POST", body: JSON.stringify(body) })).status).toBe(400)
    }
  })

  test("a read-only grant can read but not write", async () => {
    access = "read"
    try {
      expect((await call("/v1/tasks")).status).toBe(200)
      const response = await call("/v1/tasks", { method: "POST", body: JSON.stringify({ title: "Nope", brief: "Nope" }) })
      expect(response.status).toBe(403)
      expect(await response.json()).toMatchObject({ _tag: "Forbidden", code: "read_only" })
      expect(seen.some((s) => s.method === "POST" && s.path === "tasks")).toBe(false)
    } finally {
      access = "read_write"
    }
  })

  test("a revoked app gets the database's 403", async () => {
    revoked = true
    try {
      const response = await call("/v1/sub-accounts")
      expect(response.status).toBe(403)
      expect(await response.json()).toMatchObject({ _tag: "Forbidden", code: "app_access_revoked" })
    } finally {
      revoked = false
    }
  })
})
