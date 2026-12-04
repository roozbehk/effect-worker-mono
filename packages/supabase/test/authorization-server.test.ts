import { describe, expect, test } from "bun:test"
import { makeAuthorizationServer } from "../src"

const supabaseUrl = new URL("https://abcdefgh.supabase.test")
const issuer = new URL("https://mcp.dentalinsight.test/mcp")

const server = (respond: (request: Request) => Response | Promise<Response>) => {
  const seen: Request[] = []
  const fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    seen.push(request)
    return respond(request)
  }, { preconnect: () => {} }) as typeof globalThis.fetch
  return { seen, as: makeAuthorizationServer({ issuer, supabaseUrl, fetch }) }
}
const get = (path: string) => new Request(`https://mcp.dentalinsight.test${path}`)

describe("authorization server", () => {
  test("publishes metadata on its own origin, without the Supabase address", async () => {
    const { as } = server(() => new Response(null, { status: 500 }))
    const response = await as.handle(get("/.well-known/oauth-authorization-server"))
    const body = await response.json() as Record<string, string>
    expect(body).toMatchObject({
      issuer: "https://mcp.dentalinsight.test",
      authorization_endpoint: "https://mcp.dentalinsight.test/oauth/authorize",
      token_endpoint: "https://mcp.dentalinsight.test/oauth/token",
      registration_endpoint: "https://mcp.dentalinsight.test/oauth/register",
    })
    expect(JSON.stringify(body)).not.toContain("supabase")
  })

  test("authorize asks Supabase server-side and sends the browser straight to the consent page", async () => {
    const { as, seen } = server(() =>
      new Response(null, { status: 302, headers: { location: "https://dentalinsight.app/oauth/consent?authorization_id=a1" } })
    )
    const response = await as.handle(get("/oauth/authorize?client_id=c1&code_challenge=x&state=s"))
    expect(response.status).toBe(302)
    expect(response.headers.get("location")).toBe("https://dentalinsight.app/oauth/consent?authorization_id=a1")
    expect(seen[0]?.url).toBe("https://abcdefgh.supabase.test/auth/v1/oauth/authorize?client_id=c1&code_challenge=x&state=s")
    expect(seen[0]?.redirect).toBe("manual")
  })

  test("never redirects the browser to Supabase", async () => {
    const { as } = server(() => new Response(null, { status: 302, headers: { location: "/auth/v1/somewhere" } }))
    const response = await as.handle(get("/oauth/authorize?client_id=c1"))
    expect(response.status).toBe(503)
    expect(response.headers.get("location")).toBeNull()
  })

  test("forwards token and registration requests, dropping id_token", async () => {
    const { as, seen } = server((request) =>
      new URL(request.url).pathname.endsWith("/token")
        ? Response.json({ access_token: "at", refresh_token: "rt", token_type: "bearer", id_token: "issued-by-supabase" })
        : Response.json({ client_id: "c1" }, { status: 201 })
    )
    const token = await as.handle(new Request("https://mcp.dentalinsight.test/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "grant_type=authorization_code&code=abc",
    }))
    expect(await token.json()).toEqual({ access_token: "at", refresh_token: "rt", token_type: "bearer" })
    expect(seen[0]?.url).toBe("https://abcdefgh.supabase.test/auth/v1/oauth/token")
    expect(await seen[0]?.text()).toBe("grant_type=authorization_code&code=abc")

    const register = await as.handle(new Request("https://mcp.dentalinsight.test/oauth/register", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: ["https://claude.ai/cb"] }),
    }))
    expect(register.status).toBe(201)
    expect(seen[1]?.url).toBe("https://abcdefgh.supabase.test/auth/v1/oauth/clients/register")
  })

  test("passes OAuth errors through and hides outages", async () => {
    const bad = server(() => Response.json({ error: "invalid_grant", error_description: "bad code" }, { status: 400 }))
    const r1 = await bad.as.handle(new Request("https://mcp.dentalinsight.test/oauth/token", { method: "POST", body: "x" }))
    expect(r1.status).toBe(400)
    expect(await r1.json()).toMatchObject({ error: "invalid_grant" })
    const down = server(() => new Response("<html>abcdefgh.supabase.test down</html>", { status: 502 }))
    const r2 = await down.as.handle(new Request("https://mcp.dentalinsight.test/oauth/token", { method: "POST", body: "x" }))
    expect(r2.status).toBe(503)
    expect(await r2.text()).not.toContain("supabase")
  })
})
