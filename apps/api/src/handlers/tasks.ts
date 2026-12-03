import { DentalApi } from "@repo/contracts/api"
import { Forbidden, TaskStatusSchema } from "@repo/domain"
import { Effect, Schema as S } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { one, pageParams, makeWithDb, query, requireWrite, toPage } from "@/services/db"

const Row = S.Struct({
  id: S.String,
  title: S.String,
  brief: S.String,
  status: TaskStatusSchema,
  sub_account_id: S.NullOr(S.String),
  result: S.NullOr(S.String),
  error: S.NullOr(S.String),
  run_count: S.Number,
  last_run_at: S.NullOr(S.String),
  completed_at: S.NullOr(S.String),
  created_at: S.String,
  updated_at: S.String,
})
const select = "id,title,brief,status,sub_account_id,result,error,run_count,last_run_at,completed_at,created_at,updated_at"
const toTask = (r: typeof Row.Type) => ({
  id: r.id,
  title: r.title,
  brief: r.brief,
  status: r.status,
  subAccountId: r.sub_account_id,
  result: r.result,
  error: r.error,
  runCount: r.run_count,
  lastRunAt: r.last_run_at,
  completedAt: r.completed_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

const getTask = (id: string) => one({ method: "GET", path: "tasks", params: { select, id: `eq.${id}` } }, Row, "Task")

/** Sophie has already read the brief of a queued or running task, so those stay as they are. */
const editable = "in.(idea,review,completed,failed,discarded)"

const patch = (id: string, body: Record<string, unknown>) =>
  query({ method: "PATCH", path: "tasks", params: { select, id: `eq.${id}`, status: editable }, body }, S.Array(Row)).pipe(
    Effect.flatMap((rows) =>
      rows[0] !== undefined
        ? Effect.succeed(rows[0])
        // No row changed: the task is missing (404) or Sophie is on it.
        : getTask(id).pipe(Effect.flatMap(() =>
          Effect.fail(new Forbidden({ code: "task_running", message: "Sophie is working on this task. Try again once the run finishes." }))
        ))
    ),
  )

export const TasksGroupLive = HttpApiBuilder.group(DentalApi, "tasks", (handlers) =>
  Effect.map(makeWithDb, (withDb) =>
  handlers
    .handle("list", ({ query: q }) => {
      const page = pageParams(q)
      const params: Record<string, string> = { select, order: "updated_at.desc", ...page.params }
      if (q.status) params.status = `eq.${q.status}`
      if (q.subAccountId) params.sub_account_id = `eq.${q.subAccountId}`
      return query({ method: "GET", path: "tasks", params }, S.Array(Row)).pipe(
        Effect.map((rows) => toPage(rows, page, toTask)),
        withDb,
      )
    })
    .handle("get", ({ params }) => getTask(params.id).pipe(Effect.map(toTask), withDb))
    .handle("create", ({ payload }) =>
      requireWrite.pipe(
        Effect.flatMap((grant) =>
          query({
            method: "POST",
            path: "tasks",
            params: { select },
            body: {
              agency_id: grant.agency_id,
              sub_account_id: payload.subAccountId ?? null,
              title: payload.title,
              brief: payload.brief,
            },
          }, S.Array(Row))
        ),
        Effect.flatMap((rows) => rows[0] ? Effect.succeed(toTask(rows[0])) : Effect.die("The insert returned no row")),
        withDb,
      ))
    .handle("update", ({ params, payload }) =>
      requireWrite.pipe(
        Effect.andThen(() => {
          const body: Record<string, string> = {}
          if (payload.title !== undefined) body.title = payload.title
          if (payload.brief !== undefined) body.brief = payload.brief
          return Object.keys(body).length === 0 ? getTask(params.id) : patch(params.id, body)
        }),
        Effect.map(toTask),
        withDb,
      ))
    .handle("setStatus", ({ params, payload }) =>
      requireWrite.pipe(
        Effect.andThen(patch(params.id, { status: payload.status })),
        Effect.map(toTask),
        withDb,
      ))))
