/**
 * @repo/supabase
 *
 * Supabase access for the Dental Insight API and MCP Workers.
 *
 * @module
 */
export { authIssuer, SupabaseProject, type SupabaseProjectShape } from "./project"
export { bearerToken, invalidToken, makeTokenVerifier, TokenVerifier, verifyCaller, type TokenVerifierShape } from "./verify"
export {
  liveFetch,
  makePostgrest,
  Postgrest,
  toPostgrestError,
  type PostgrestError,
  type PostgrestRequest,
  type PostgrestShape
} from "./postgrest"
export {
  AUTHORIZATION_SERVER_PATHS,
  authorizationServerMetadata,
  makeAuthorizationServer,
  type AuthorizationServerOptions
} from "./authorization-server"
export { bearerChallenge, resourceId, resourceMetadata, resourceMetadataUrl, type ResourceMetadataOptions } from "./metadata"
