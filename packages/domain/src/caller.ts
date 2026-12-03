/**
 * The verified caller of the public API or the MCP server.
 *
 * @module
 */
import { Context, type Redacted } from "effect"

export interface CallerShape {
  /** The Supabase user id (`sub`). */
  readonly userId: string
  readonly email: string
  /** The OAuth client that obtained the token. */
  readonly clientId: string
  /** The access token, forwarded to Supabase so Row Level Security applies. */
  readonly token: Redacted.Redacted<string>
}

/** The connected app and person behind the request's bearer token. */
export class Caller extends Context.Service<Caller, CallerShape>()("@repo/domain/Caller") {}
