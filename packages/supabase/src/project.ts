/**
 * The Supabase project behind Dental Insight.
 *
 * @module
 */
import { Context, type Redacted } from "effect"

export interface SupabaseProjectShape {
  /** The project URL, such as `https://<ref>.supabase.co`. */
  readonly url: URL
  /** The publishable key (`sb_publishable_...`). It only identifies the project. */
  readonly publishableKey: Redacted.Redacted<string>
}

export class SupabaseProject extends Context.Service<SupabaseProject, SupabaseProjectShape>()(
  "@repo/supabase/SupabaseProject",
) {}

/** Supabase Auth's issuer, which is also the OAuth 2.1 authorization server. */
export const authIssuer = (url: URL) => new URL("/auth/v1", url).href
