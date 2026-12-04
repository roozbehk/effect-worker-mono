/**
 * Dental Insight's own OAuth 2.1 authorization server, in front of Supabase Auth.
 *
 * MCP clients show the authorization server's address while they connect
 * ("Opening https://…/authorize"), so pointing them at Supabase Auth would show
 * the Supabase project's address. Instead each Worker publishes itself as the
 * authorization server (RFC 8414) and forwards the four OAuth calls to
 * Supabase Auth server-side:
 *
 * - `GET /oauth/authorize`: asks Supabase for the authorization and redirects
 *   the browser straight to where Supabase would send it, which is
 *   dentalinsight.app/oauth/consent. The browser never visits Supabase.
 * - `POST /oauth/token` and `POST /oauth/register`: forwarded as they are.
 *   `id_token` is dropped from token responses: it names Supabase as its
 *   issuer, and MCP clients don't use it.
 *
 * Supabase still issues, signs and revokes every token, so nothing about
 * what a token reaches changes.
 *
 * @module
 */

export interface AuthorizationServerOptions {
  /** This server's origin, such as `https://mcp.dentalinsight.app`. */
  readonly issuer: URL
  /** The Supabase project URL. */
  readonly supabaseUrl: URL
  readonly fetch?: typeof globalThis.fetch | undefined
}

export const AUTHORIZATION_SERVER_PATHS = [
  "/.well-known/oauth-authorization-server",
  "/oauth/authorize",
  "/oauth/token",
  "/oauth/register",
] as const

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version",
  "access-control-max-age": "86400",
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...cors } })

const oauthError = (status: number, error: string, description: string) =>
  json({ error, error_description: description }, status)

export const authorizationServerMetadata = (issuer: URL) => {
  const origin = issuer.origin
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_basic", "client_secret_post"],
    scopes_supported: ["email", "profile"],
    service_documentation: "https://dentalinsight.app/dashboard/agency/connected-apps",
  }
}

export const makeAuthorizationServer = (options: AuthorizationServerOptions) => {
  const fetch = options.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init))
  const upstream = (path: string) => new URL(`/auth/v1/oauth/${path}`, options.supabaseUrl)
  const metadata = authorizationServerMetadata(options.issuer)

  const unavailable = () =>
    oauthError(503, "temporarily_unavailable", "Dental Insight sign-in is unavailable. Try again shortly.")

  const authorize = async (request: Request) => {
    const target = upstream("authorize")
    target.search = new URL(request.url).search
    const response = await fetch(target, { redirect: "manual", headers: { accept: "text/html" } })
    const location = response.headers.get("location")
    if (response.status >= 300 && response.status < 400 && location) {
      const next = new URL(location, target)
      // Only ever send the browser to dentalinsight.app or back to the client, never to Supabase.
      if (next.origin === options.supabaseUrl.origin) return unavailable()
      return new Response(null, { status: 302, headers: { location: next.href, "cache-control": "no-store" } })
    }
    if (response.status >= 500) return unavailable()
    return oauthError(400, "invalid_request", "This sign-in request isn't valid. Go back to the app and connect again.")
  }

  const forward = async (request: Request, path: "token" | "register") => {
    const headers = new Headers({ accept: "application/json" })
    for (const name of ["content-type", "authorization"]) {
      const value = request.headers.get(name)
      if (value) headers.set(name, value)
    }
    const response = await fetch(upstream(path === "token" ? "token" : "clients/register"), {
      method: "POST",
      headers,
      body: await request.arrayBuffer(),
    })
    if (response.status >= 500) return unavailable()
    const text = await response.text()
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      return unavailable()
    }
    if (path === "token" && body && typeof body === "object" && "id_token" in body) {
      const { id_token: _, ...rest } = body as Record<string, unknown>
      body = rest
    }
    return json(body, response.status)
  }

  return {
    metadata,
    handle: async (request: Request): Promise<Response> => {
      const { pathname } = new URL(request.url)
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors })
      try {
        if (pathname === "/.well-known/oauth-authorization-server" && request.method === "GET") return json(metadata)
        if (pathname === "/oauth/authorize" && request.method === "GET") return await authorize(request)
        if (pathname === "/oauth/token" && request.method === "POST") return await forward(request, "token")
        if (pathname === "/oauth/register" && request.method === "POST") return await forward(request, "register")
      } catch {
        return unavailable()
      }
      return new Response(null, { status: 405, headers: cors })
    },
  }
}
