/**
 * Bearer authentication for the Dental Insight API.
 *
 * Callers send a Supabase access token from a connected app (OAuth 2.1). The
 * server verifies it and provides the `Caller`; every query then runs as that
 * person, and the database decides what the app may reach.
 *
 * @module
 */
import { Caller, Unauthorized, UpstreamUnavailable } from "@repo/domain"
import { HttpApiMiddleware, HttpApiSecurity } from "effect/http-api"

export class Authorization extends HttpApiMiddleware.Service<Authorization, {
  provides: Caller
}>()("@repo/contracts/Authorization", {
  security: { bearer: HttpApiSecurity.bearer },
  error: [Unauthorized, UpstreamUnavailable],
}) {}
