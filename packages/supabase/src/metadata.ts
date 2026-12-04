/**
 * OAuth 2.0 Protected Resource Metadata (RFC 9728) for the API and MCP Workers.
 *
 * An MCP client that gets a 401 reads `resource_metadata` from the
 * `WWW-Authenticate` header, fetches this document, and finds the Worker itself
 * as the authorization server (./authorization-server.ts, which forwards to
 * Supabase Auth). It then registers itself, sends the person to
 * dentalinsight.app/oauth/consent, and comes back with an access token.
 *
 * @module
 */

export interface ResourceMetadataOptions {
  /** The protected resource, such as `https://mcp.dentalinsight.app/mcp`. */
  readonly resource: URL
}

/** Where a resource's metadata lives: `/.well-known/oauth-protected-resource` plus the resource's path. */
export const resourceMetadataUrl = (resource: URL) => {
  const path = resource.pathname.replace(/\/$/, "")
  return new URL(`/.well-known/oauth-protected-resource${path}`, resource.origin)
}

/** The resource's canonical identifier: its origin and path, without a trailing slash. */
export const resourceId = (resource: URL) => resource.origin + resource.pathname.replace(/\/$/, "")

export const resourceMetadata = ({ resource }: ResourceMetadataOptions) => ({
  resource: resourceId(resource),
  authorization_servers: [resource.origin],
  bearer_methods_supported: ["header"],
  scopes_supported: ["email", "profile"],
  resource_name: "Dental Insight",
  resource_documentation: "https://dentalinsight.app/dashboard/agency/connected-apps",
})

/** The `WWW-Authenticate` value for a 401 from `resource`. */
export const bearerChallenge = (resource: URL) =>
  `Bearer realm="Dental Insight", resource_metadata="${resourceMetadataUrl(resource).href}"`
