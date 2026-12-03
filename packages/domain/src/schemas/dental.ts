/**
 * Dental Insight Schemas
 *
 * Inputs the public API and the MCP server validate, with the database's own
 * limits (supabase/migrations/20261212130000_tasks.sql in dentalinsight.app).
 *
 * @module
 */
import { Schema as S } from "effect"

/** A UUID, as every Dental Insight id is (any version: Postgres accepts them all). */
export const UuidSchema = S.String.check(
  S.isPattern(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, { message: "Expected a UUID" })
)

export const TASK_TITLE_MAX = 120
export const TASK_BRIEF_MAX = 4000

/** A task's title: 1 to 120 characters, without surrounding spaces. */
export const TaskTitleSchema = S.String.check(
  S.isTrimmed({ message: "Remove spaces around the title" }),
  S.isMinLength(1, { message: "The title is required" }),
  S.isMaxLength(TASK_TITLE_MAX, { message: `Keep the title to ${TASK_TITLE_MAX} characters` })
)

/** A task's brief: 1 to 4,000 characters, without surrounding spaces. */
export const TaskBriefSchema = S.String.check(
  S.isTrimmed({ message: "Remove spaces around the brief" }),
  S.isMinLength(1, { message: "The brief is required" }),
  S.isMaxLength(TASK_BRIEF_MAX, { message: `Keep the brief to ${TASK_BRIEF_MAX} characters` })
)

/** Every task status. Sophie's runs set queued, running, review and failed. */
export const TaskStatusSchema = S.Literals(["idea", "queued", "running", "review", "completed", "failed", "discarded"])
export type TaskStatus = typeof TaskStatusSchema.Type

/**
 * The statuses a connected app may set. `queued` starts a paid run, so it is
 * left to the app itself.
 */
export const SettableTaskStatusSchema = S.Literals(["idea", "completed", "discarded"])
export type SettableTaskStatus = typeof SettableTaskStatusSchema.Type

/** What the person allowed on the consent page. */
export const AppAccessSchema = S.Literals(["read", "read_write"])
export type AppAccess = typeof AppAccessSchema.Type
