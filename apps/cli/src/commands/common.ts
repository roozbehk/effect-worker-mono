import { PAGE_LIMIT_MAX } from "@repo/contracts/api"
import { UuidSchema } from "@repo/domain"
import { Option, Schema } from "effect"
import { Flag } from "effect/cli"

export const subAccountFlag = Flag.String("sub-account").pipe(
  Flag.withSchema(UuidSchema),
  Flag.optional,
  Flag.withDescription("Only this sub-account (practice), by id"),
)

export const limitFlag = Flag.Int("limit").pipe(
  Flag.withSchema(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: PAGE_LIMIT_MAX }))),
  Flag.optional,
  Flag.withDescription(`How many to show, 1 to ${PAGE_LIMIT_MAX} (default 50)`),
)

export const offsetFlag = Flag.Int("offset").pipe(
  Flag.withSchema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100_000 }))),
  Flag.optional,
  Flag.withDescription("How many to skip: the offset the previous page printed"),
)

export const page = (limit: Option.Option<number>, offset: Option.Option<number>) => ({
  ...(Option.isSome(limit) ? { limit: limit.value } : {}),
  ...(Option.isSome(offset) ? { offset: offset.value } : {}),
})

export const pageHint = (result: { readonly hasMore: boolean; readonly nextOffset: number | null }) =>
  result.hasMore && result.nextOffset !== null ? [`More: --offset ${result.nextOffset}`] : []
