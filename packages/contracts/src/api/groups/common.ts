/**
 * Schemas shared by the Dental Insight API groups.
 *
 * @module
 */
import { Forbidden, NotFound, Unauthorized, UpstreamUnavailable } from "@repo/domain"
import { Schema as S } from "effect"

/** An ISO 8601 timestamp, as Supabase returns it. */
export const Timestamp = S.String.annotate({ description: "ISO 8601 timestamp" })

/** Errors any authenticated endpoint can return. */
export const ReadErrors = [Unauthorized, Forbidden, NotFound, UpstreamUnavailable] as const
export const ReadOneErrors = ReadErrors

export const PAGE_LIMIT_DEFAULT = 50
export const PAGE_LIMIT_MAX = 200

/** `limit` (1-200, default 50) and `offset` (default 0), newest first. */
export const PageQuery = {
  limit: S.optional(S.FiniteFromString.check(S.isInt(), S.isBetween({ minimum: 1, maximum: PAGE_LIMIT_MAX }))),
  offset: S.optional(S.FiniteFromString.check(S.isInt(), S.isBetween({ minimum: 0, maximum: 100_000 }))),
}

/** One page of a list. `nextOffset` is the `offset` for the next page, or null on the last. */
export const Page = <A extends S.Top>(item: A) =>
  S.Struct({
    items: S.Array(item),
    hasMore: S.Boolean,
    nextOffset: S.NullOr(S.Number),
  })
