/**
 * Dental Insight API Errors
 *
 * Errors the public API (api.dentalinsight.app) and the MCP server share. Each
 * carries a message that is safe to show to the caller or the model.
 *
 * @module
 */
import { Schema as S } from "effect"

/**
 * The bearer token is missing, expired or not from a connected app.
 *
 * HTTP Status: 401 Unauthorized
 */
export class Unauthorized extends S.TaggedError<Unauthorized>()(
  "Unauthorized",
  { message: S.String },
  { httpApiStatus: 401 }
) {}

/**
 * The connected app's grant doesn't allow this, or the app was disconnected.
 *
 * HTTP Status: 403 Forbidden
 */
export class Forbidden extends S.TaggedError<Forbidden>()(
  "Forbidden",
  {
    /** `read_only`, `app_access_revoked`, `app_not_allowed` or `not_allowed`. */
    code: S.String,
    message: S.String
  },
  { httpApiStatus: 403 }
) {}

/**
 * The resource doesn't exist, or the caller can't see it.
 *
 * HTTP Status: 404 Not Found
 */
export class NotFound extends S.TaggedError<NotFound>()(
  "NotFound",
  { message: S.String },
  { httpApiStatus: 404 }
) {}

/**
 * Dental Insight's database couldn't be reached or answered unexpectedly.
 *
 * HTTP Status: 503 Service Unavailable
 */
export class UpstreamUnavailable extends S.TaggedError<UpstreamUnavailable>()(
  "UpstreamUnavailable",
  { message: S.String },
  { httpApiStatus: 503 }
) {}
