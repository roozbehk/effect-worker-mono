import {
  SettableTaskStatusSchema,
  TaskBriefSchema,
  TaskStatusSchema,
  TaskTitleSchema,
  UuidSchema
} from "@repo/domain"
import { Schema as S } from "effect"
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { Authorization } from "../security"
import { Page, PageQuery, ReadErrors, ReadOneErrors, Timestamp } from "./common"

/** Work the agency hands to Sophie, its AI teammate. */
export const TaskSchema = S.Struct({
  id: S.String,
  title: S.String,
  brief: S.String,
  status: TaskStatusSchema,
  /** The practice it's about; null for agency-wide work. */
  subAccountId: S.NullOr(S.String),
  /** Sophie's deliverable from the latest run. */
  result: S.NullOr(S.String),
  /** Why the latest run failed. */
  error: S.NullOr(S.String),
  runCount: S.Number,
  lastRunAt: S.NullOr(Timestamp),
  completedAt: S.NullOr(Timestamp),
  createdAt: Timestamp,
  updatedAt: Timestamp,
})
export type Task = typeof TaskSchema.Type

export const CreateTaskSchema = S.Struct({
  title: TaskTitleSchema,
  brief: TaskBriefSchema,
  subAccountId: S.optional(S.NullOr(UuidSchema)),
})

export const UpdateTaskSchema = S.Struct({
  title: S.optional(TaskTitleSchema),
  brief: S.optional(TaskBriefSchema),
})

export const SetTaskStatusSchema = S.Struct({ status: SettableTaskStatusSchema })

export const TasksGroup = HttpApiGroup.make("tasks")
  .add(HttpApiEndpoint.get("list", "/tasks", {
    query: { ...PageQuery, status: S.optional(TaskStatusSchema), subAccountId: S.optional(UuidSchema) },
    success: Page(TaskSchema),
    error: ReadErrors,
  }))
  .add(HttpApiEndpoint.get("get", "/tasks/:id", { params: { id: UuidSchema }, success: TaskSchema, error: ReadOneErrors }))
  .add(HttpApiEndpoint.post("create", "/tasks", { payload: CreateTaskSchema, success: TaskSchema, error: ReadOneErrors }))
  .add(HttpApiEndpoint.patch("update", "/tasks/:id", {
    params: { id: UuidSchema },
    payload: UpdateTaskSchema,
    success: TaskSchema,
    error: ReadOneErrors,
  }))
  .add(HttpApiEndpoint.post("setStatus", "/tasks/:id/status", {
    params: { id: UuidSchema },
    payload: SetTaskStatusSchema,
    success: TaskSchema,
    error: ReadOneErrors,
  }))
  .middleware(Authorization)
