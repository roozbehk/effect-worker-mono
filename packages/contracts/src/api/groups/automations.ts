import { UuidSchema } from "@repo/domain"
import { Schema as S } from "effect"
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { Authorization } from "../security"
import { Page, PageQuery, ReadErrors, ReadOneErrors, Timestamp } from "./common"

export const AutomationSchema = S.Struct({
  id: S.String,
  name: S.String,
  description: S.String,
  /** The latest published version; 0 before the first publish. */
  latestVersion: S.Number,
  createdAt: Timestamp,
  updatedAt: Timestamp,
})

/** An automation on one practice, at a version. */
export const AssignmentSchema = S.Struct({
  id: S.String,
  subAccountId: S.String,
  version: S.Number,
  enabled: S.Boolean,
  createdAt: Timestamp,
})

export const AutomationDetailSchema = S.Struct({
  ...AutomationSchema.fields,
  /** The latest published definition (trigger and steps), or null before the first publish. */
  definition: S.NullOr(S.Unknown),
  assignments: S.Array(AssignmentSchema),
})

export const RunSchema = S.Struct({
  id: S.String,
  automationId: S.String,
  assignmentId: S.String,
  subAccountId: S.String,
  status: S.String,
  version: S.Number,
  test: S.Boolean,
  error: S.NullOr(S.String),
  createdAt: Timestamp,
  finishedAt: S.NullOr(Timestamp),
})

export const RunStepSchema = S.Struct({
  stepId: S.String,
  type: S.String,
  status: S.String,
  error: S.NullOr(S.String),
  startedAt: Timestamp,
  finishedAt: S.NullOr(Timestamp),
})

export const RunDetailSchema = S.Struct({ ...RunSchema.fields, steps: S.Array(RunStepSchema) })

export const AutomationsGroup = HttpApiGroup.make("automations")
  .add(HttpApiEndpoint.get("list", "/automations", {
    query: PageQuery,
    success: Page(AutomationSchema),
    error: ReadErrors,
  }))
  .add(HttpApiEndpoint.get("get", "/automations/:id", {
    params: { id: UuidSchema },
    success: AutomationDetailSchema,
    error: ReadOneErrors,
  }))
  .add(HttpApiEndpoint.get("runs", "/automations/:id/runs", {
    params: { id: UuidSchema },
    query: { ...PageQuery, subAccountId: S.optional(UuidSchema) },
    success: Page(RunSchema),
    error: ReadErrors,
  }))
  .add(HttpApiEndpoint.get("run", "/runs/:id", {
    params: { id: UuidSchema },
    success: RunDetailSchema,
    error: ReadOneErrors,
  }))
  .middleware(Authorization)
