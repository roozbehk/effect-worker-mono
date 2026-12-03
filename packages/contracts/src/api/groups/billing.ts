import { UuidSchema } from "@repo/domain"
import { Schema as S } from "effect"
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { Authorization } from "../security"
import { Page, PageQuery, ReadErrors, Timestamp } from "./common"

/** A practice's credit balance, when the agency rebills it. */
export const SubAccountCreditsSchema = S.Struct({
  subAccountId: S.String,
  balance: S.Number,
  rebillingEnabled: S.Boolean,
  updatedAt: Timestamp,
})

/** One AI job: which tool ran, its status and the credits it used. */
export const JobSchema = S.Struct({
  id: S.String,
  tool: S.String,
  status: S.String,
  credits: S.Number,
  subAccountId: S.NullOr(S.String),
  userId: S.NullOr(S.String),
  createdAt: Timestamp,
  finishedAt: S.NullOr(Timestamp),
})

export const BillingGroup = HttpApiGroup.make("billing")
  .add(HttpApiEndpoint.get("credits", "/credits", {
    success: S.Struct({ items: S.Array(SubAccountCreditsSchema) }),
    error: ReadErrors,
  }))
  .add(HttpApiEndpoint.get("usage", "/usage", {
    query: { ...PageQuery, subAccountId: S.optional(UuidSchema) },
    success: Page(JobSchema),
    error: ReadErrors,
  }))
  .middleware(Authorization)
