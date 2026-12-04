import { describe, expect, test } from "bun:test"
import { Effect, Exit, Redacted, Schema } from "effect"
import { FetchHttpClient, HttpClient } from "effect/http"
import { makePostgrest, resourceMetadata, resourceMetadataUrl, bearerChallenge } from "../src"

const project = { url: new URL("https://project.supabase.test"), publishableKey: Redacted.make("sb_publishable_test") }

const run = <A>(respond: (request: Request) => Response | Promise<Response>, use: (db: ReturnType<typeof makePostgrest>) => Effect.Effect<A, unknown>) =>
  Effect.runPromiseExit(
    HttpClient.HttpClient.pipe(
      Effect.flatMap((client) => use(makePostgrest(project, Redacted.make("user-token"), client))),
      Effect.provide(FetchHttpClient.layer),
      Effect.provideService(FetchHttpClient.Fetch, Object.assign(
        async (input: RequestInfo | URL, init?: RequestInit) => respond(new Request(input, init)),
        { preconnect: globalThis.fetch.preconnect },
      )),
    ),
  )

const failure = (exit: Exit.Exit<unknown, unknown>) =>
  Exit.isFailure(exit) && exit.cause.reasons[0]?._tag === "Fail" ? exit.cause.reasons[0].error as { _tag: string; code?: string } : undefined

const Rows = Schema.Array(Schema.Struct({ id: Schema.String }))

describe("makePostgrest", () => {
  test("queries as the caller with the publishable key and decodes the rows", async () => {
    let seen: Request | undefined
    const exit = await run(
      (request) => { seen = request; return Response.json([{ id: "a" }]) },
      (db) => db.request({ method: "GET", path: "tasks", params: { select: "id", "id": "eq.a" } }, Rows),
    )
    expect(Exit.isSuccess(exit) && exit.value).toEqual([{ id: "a" }])
    const url = new URL(seen!.url)
    expect(url.pathname).toBe("/rest/v1/tasks")
    expect(url.searchParams.get("id")).toBe("eq.a")
    expect(seen!.headers.get("authorization")).toBe("Bearer user-token")
    expect(seen!.headers.get("apikey")).toBe("sb_publishable_test")
  })

  test("sends writes as JSON and asks for the written rows back", async () => {
    let body = ""
    let prefer = ""
    await run(
      async (request) => {
        body = await request.text()
        prefer = request.headers.get("prefer") ?? ""
        return Response.json([{ id: "b" }], { status: 201 })
      },
      (db) => db.request({ method: "POST", path: "tasks", body: { title: "T" } }, Rows),
    )
    expect(JSON.parse(body)).toEqual({ title: "T" })
    expect(prefer).toBe("return=representation")
  })

  test("maps the gate's and Postgres's refusals without leaking details", async () => {
    const cases: Array<[number, unknown, string, string?]> = [
      [401, { code: "PGRST301", message: "JWT expired" }, "Unauthorized"],
      [401, { code: "second_step_required", message: "x" }, "Unauthorized"],
      [401, { message: "Invalid API key", hint: "Double check your Supabase `anon` or `service_role` API key." }, "UpstreamUnavailable"],
      [401, { message: "No API key found in request" }, "UpstreamUnavailable"],
      [403, { code: "app_access_revoked", message: "This app is no longer connected" }, "Forbidden", "app_access_revoked"],
      [403, { code: "app_not_allowed", message: "Connected apps can't do this." }, "Forbidden", "app_not_allowed"],
      [403, { code: "42501", message: "new row violates row-level security policy for table \"tasks\"" }, "Forbidden", "not_allowed"],
      [409, { code: "23503", message: "insert or update violates foreign key" }, "NotFound"],
      [500, { code: "XX000", message: "internal details" }, "UpstreamUnavailable"],
      [502, "<html>bad gateway</html>", "UpstreamUnavailable"],
    ]
    for (const [status, body, tag, code] of cases) {
      const exit = await run(
        () => typeof body === "string" ? new Response(body, { status }) : Response.json(body, { status }),
        (db) => db.request({ method: "GET", path: "tasks" }, Rows),
      )
      const error = failure(exit)
      expect(error?._tag).toBe(tag)
      if (code) expect(error?.code).toBe(code)
      expect(JSON.stringify(error)).not.toContain("internal details")
      expect(JSON.stringify(error)).not.toContain("row-level")
    }
  })

  test("reports a response that doesn't match the schema as an outage", async () => {
    const exit = await run(() => Response.json([{ nope: 1 }]), (db) => db.request({ method: "GET", path: "tasks" }, Rows))
    expect(failure(exit)?._tag).toBe("UpstreamUnavailable")
  })
})

describe("protected resource metadata", () => {
  test("names the Worker as its own authorization server, at the RFC 9728 path", () => {
    const mcp = new URL("https://mcp.dentalinsight.app/mcp")
    expect(resourceMetadataUrl(mcp).href).toBe("https://mcp.dentalinsight.app/.well-known/oauth-protected-resource/mcp")
    expect(resourceMetadataUrl(new URL("https://api.dentalinsight.app/")).href)
      .toBe("https://api.dentalinsight.app/.well-known/oauth-protected-resource")
    expect(resourceMetadata({ resource: mcp })).toMatchObject({
      resource: "https://mcp.dentalinsight.app/mcp",
      authorization_servers: ["https://mcp.dentalinsight.app"],
    })
    expect(resourceMetadata({ resource: new URL("https://api.dentalinsight.app/") }).resource)
      .toBe("https://api.dentalinsight.app")
    expect(bearerChallenge(mcp)).toContain('resource_metadata="https://mcp.dentalinsight.app/.well-known/oauth-protected-resource/mcp"')
  })
})
