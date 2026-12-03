import { afterAll, describe, expect, test } from "bun:test"
import { Caller, Unauthorized } from "@repo/domain"
import { Effect, Redacted } from "effect"
import { McpClient, McpProtocol, McpTest } from "effect/ai"
import { FetchHttpClient } from "effect/http"
import { makeRegistrations, makeWorker } from "../src/runtime"

const taskId = "00000000-0000-4000-c000-000000000001"
const task = {
  id: taskId, title: "Recall email", brief: "Spring push", status: "idea", subAccountId: null, result: null, error: null,
  runCount: 0, lastRunAt: null, completedAt: null, createdAt: "2027-01-01T00:00:00Z", updatedAt: "2027-01-02T00:00:00Z",
}

interface Seen { method: string; path: string; auth: string | null; body: string }
let seen: Seen[] = []

// A fake API Worker, answering as api.dentalinsight.app would.
const api = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    seen.push({ method: request.method, path: url.pathname + url.search, auth: request.headers.get("authorization"), body: await request.text() })
    if (url.pathname === "/v1/me") {
      return Response.json({
        user: { id: "u1", email: "owner@acme.test" }, app: { clientId: "claude", name: "Claude" },
        agency: { id: "a1", name: "Acme Dental" }, role: "owner", access: "read",
      })
    }
    if (url.pathname === "/v1/tasks" && request.method === "GET") return Response.json({ items: [task], hasMore: false, nextOffset: null })
    if (url.pathname === "/v1/tasks" && request.method === "POST") {
      return Response.json({ _tag: "Forbidden", code: "read_only", message: "This app has read-only access." }, { status: 403 })
    }
    if (url.pathname.startsWith("/v1/tasks/")) return Response.json({ _tag: "NotFound", message: "Task not found." }, { status: 404 })
    return new Response("internal details", { status: 500 })
  },
})
afterAll(() => api.stop(true))

const connection = { baseUrl: new URL(api.url.origin) }
const caller = Caller.of({ userId: "u1", email: "owner@acme.test", clientId: "claude", token: Redacted.make("user-token") })

const withClient = <A, E>(run: (client: McpTest.Client) => Effect.Effect<A, E>) => {
  seen = []
  return Effect.runPromise(McpTest.makeClient(makeRegistrations(connection), { protocols: [McpProtocol.v2026_07_28] }).pipe(
    Effect.flatMap(run),
    Effect.provideService(Caller, caller),
    Effect.scoped,
    // The Worker provides Caller per request; the type keeps it as an MCP request marker.
  ) as Effect.Effect<A, unknown>)
}

describe("tools", () => {
  test("lists every tool, marking reads read-only and writes not destructive", async () => {
    const tools = await withClient((client) => Effect.map(client.listTools(), (r) => r.tools))
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]))
    expect(Object.keys(byName).sort()).toEqual([
      "create_task", "get_automation", "get_credits", "get_run", "get_sub_account", "get_task", "get_usage",
      "list_automation_runs", "list_automations", "list_sub_accounts", "list_tasks", "list_team",
      "set_task_status", "update_task", "whoami",
    ])
    expect(byName.list_tasks?.annotations?.readOnlyHint).toBe(true)
    expect(byName.create_task?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    expect(JSON.stringify(byName.set_task_status?.inputSchema)).not.toContain("queued")
  })

  test("calls the API as the caller, with their own token", async () => {
    const [me, tasks] = await withClient((client) =>
      Effect.all([client.callTool({ name: "whoami" }), client.callTool({ name: "list_tasks", arguments: { status: "idea", limit: 10 } })])
    )
    expect(me.structuredContent).toMatchObject({ agency: { name: "Acme Dental" }, access: "read" })
    expect(tasks.structuredContent).toMatchObject({ items: [{ id: taskId }] })
    expect(seen.map((s) => s.auth)).toEqual(["Bearer user-token", "Bearer user-token"])
    expect(seen[1]?.path).toBe("/v1/tasks?limit=10&status=idea")
  })

  test("passes on the API's own messages and hides anything else", async () => {
    const results = await withClient((client) =>
      Effect.all([
        client.callTool({ name: "create_task", arguments: { title: "Idea", brief: "Do it" } }),
        client.callTool({ name: "get_task", arguments: { taskId } }),
        client.callTool({ name: "get_credits" }),
      ])
    )
    expect(results.map((r) => r.isError)).toEqual([true, true, true])
    expect(results.map((r) => r.content)).toEqual([
      [{ type: "text", text: "This app has read-only access." }],
      [{ type: "text", text: "Task not found." }],
      [{ type: "text", text: "Dental Insight is unavailable. Try again shortly." }],
    ])
  })

  test("validates arguments before calling the API", async () => {
    const results = await withClient((client) =>
      Effect.all([
        client.callTool({ name: "set_task_status", arguments: { taskId, status: "queued" } }),
        client.callTool({ name: "get_task", arguments: { taskId: "nope" } }),
        client.callTool({ name: "create_task", arguments: { title: "x".repeat(121), brief: "b" } }),
        client.callTool({ name: "list_tasks", arguments: { limit: 1000 } }),
      ])
    )
    expect(results.map((r) => r.isError)).toEqual([true, true, true, true])
    expect(seen).toEqual([])
  })
})

describe("the Worker", () => {
  const verifier = {
    verify: (token: string) =>
      token === "good" ? Effect.succeed({ ...caller, token: Redacted.make("good") }) : Effect.fail(new Unauthorized({ message: "Sign in again." })),
  }
  const worker = makeWorker({
    api: connection,
    supabaseUrl: new URL("https://project.supabase.test"),
    publicUrl: new URL("https://mcp.dentalinsight.test/mcp"),
    verifier,
  })
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {} }
  const fetchAs = (token?: string) => Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      if (token) request.headers.set("authorization", `Bearer ${token}`)
      return worker.fetch(request, {}, ctx)
    },
    { preconnect: globalThis.fetch.preconnect },
  )
  const listTools = (token?: string) =>
    Effect.runPromise(McpClient.McpClient.use((client) => client.listTools()).pipe(
      Effect.provide(McpClient.layerHttp({
        url: "https://mcp.dentalinsight.test/mcp", name: "test", version: "0.1.0", protocol: McpProtocol.v2026_07_28,
      })),
      Effect.provide(FetchHttpClient.layer),
      Effect.provideService(FetchHttpClient.Fetch, fetchAs(token)),
      Effect.timeout("5 seconds"),
    ))

  test("publishes protected resource metadata that points to Supabase Auth", async () => {
    for (const path of ["/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource"]) {
      const response = await worker.fetch(new Request(`https://mcp.dentalinsight.test${path}`), {}, ctx)
      expect(await response.json()).toMatchObject({
        resource: "https://mcp.dentalinsight.test/mcp",
        authorization_servers: ["https://project.supabase.test/auth/v1"],
      })
    }
  })

  test("answers a request without a valid token with a 401 challenge", async () => {
    for (const authorization of [undefined, "Bearer bad", "Basic abc"]) {
      const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json, text/event-stream" }
      if (authorization) headers.authorization = authorization
      const response = await worker.fetch(new Request("https://mcp.dentalinsight.test/mcp", {
        method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }), {}, ctx)
      expect(response.status).toBe(401)
      expect(response.headers.get("www-authenticate"))
        .toContain('resource_metadata="https://mcp.dentalinsight.test/.well-known/oauth-protected-resource/mcp"')
    }
    await expect(listTools()).rejects.toBeDefined()
  })

  test("serves tools to a client with a valid token, calling the API as that caller", async () => {
    const tools = await listTools("good")
    expect(tools.length).toBe(15)
    seen = []
    const result = await Effect.runPromise(Effect.gen(function* () {
      const client = yield* McpClient.McpClient
      const tool = (yield* client.listTools()).find((t) => t.name === "whoami")
      if (!tool) return yield* Effect.die("whoami is missing")
      return yield* client.callTool({ tool })
    }).pipe(
      Effect.provide(McpClient.layerHttp({
        url: "https://mcp.dentalinsight.test/mcp", name: "test", version: "0.1.0", protocol: McpProtocol.v2026_07_28,
      })),
      Effect.provide(FetchHttpClient.layer),
      Effect.provideService(FetchHttpClient.Fetch, fetchAs("good")),
      Effect.timeout("5 seconds"),
    ))
    expect(JSON.stringify(result)).toContain("Acme Dental")
    expect(seen.map((s) => s.auth)).toEqual(["Bearer good"])
  })
})
