import { DentalApi } from "@repo/contracts/api"
import { Effect, Schema as S } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { one, pageParams, makeWithDb, query, toPage } from "@/services/db"

const AutomationRow = S.Struct({
  id: S.String,
  name: S.String,
  description: S.String,
  latest_version: S.Number,
  created_at: S.String,
  updated_at: S.String,
})
const automationSelect = "id,name,description,latest_version,created_at,updated_at"
const toAutomation = (r: typeof AutomationRow.Type) => ({
  id: r.id,
  name: r.name,
  description: r.description,
  latestVersion: r.latest_version,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

const AssignmentRow = S.Struct({ id: S.String, sub_account_id: S.String, version: S.Number, enabled: S.Boolean, created_at: S.String })
const VersionRow = S.Struct({ definition: S.Unknown })

const RunRow = S.Struct({
  id: S.String,
  automation_id: S.String,
  assignment_id: S.String,
  sub_account_id: S.String,
  status: S.String,
  version: S.Number,
  test: S.Boolean,
  error: S.NullOr(S.String),
  created_at: S.String,
  finished_at: S.NullOr(S.String),
})
const runSelect = "id,automation_id,assignment_id,sub_account_id,status,version,test,error,created_at,finished_at"
const toRun = (r: typeof RunRow.Type) => ({
  id: r.id,
  automationId: r.automation_id,
  assignmentId: r.assignment_id,
  subAccountId: r.sub_account_id,
  status: r.status,
  version: r.version,
  test: r.test,
  error: r.error,
  createdAt: r.created_at,
  finishedAt: r.finished_at,
})

const StepRow = S.Struct({
  step_id: S.String,
  type: S.String,
  status: S.String,
  error: S.NullOr(S.String),
  started_at: S.String,
  finished_at: S.NullOr(S.String),
})

export const AutomationsGroupLive = HttpApiBuilder.group(DentalApi, "automations", (handlers) =>
  Effect.map(makeWithDb, (withDb) =>
  handlers
    .handle("list", ({ query: q }) => {
      const page = pageParams(q)
      return query(
        { method: "GET", path: "automations", params: { select: automationSelect, order: "updated_at.desc", ...page.params } },
        S.Array(AutomationRow),
      ).pipe(Effect.map((rows) => toPage(rows, page, toAutomation)), withDb)
    })
    .handle("get", ({ params }) =>
      Effect.gen(function* () {
        const automation = yield* one(
          { method: "GET", path: "automations", params: { select: automationSelect, id: `eq.${params.id}` } },
          AutomationRow,
          "Automation",
        )
        const [versions, assignments] = yield* Effect.all([
          automation.latest_version > 0
            ? query({
              method: "GET",
              path: "automation_versions",
              params: { select: "definition", automation_id: `eq.${params.id}`, version: `eq.${automation.latest_version}` },
            }, S.Array(VersionRow))
            : Effect.succeed([]),
          query({
            method: "GET",
            path: "automation_assignments",
            params: { select: "id,sub_account_id,version,enabled,created_at", automation_id: `eq.${params.id}`, order: "created_at.asc" },
          }, S.Array(AssignmentRow)),
        ], { concurrency: 2 })
        return {
          ...toAutomation(automation),
          definition: versions[0]?.definition ?? null,
          assignments: assignments.map((a) => ({
            id: a.id,
            subAccountId: a.sub_account_id,
            version: a.version,
            enabled: a.enabled,
            createdAt: a.created_at,
          })),
        }
      }).pipe(withDb))
    .handle("runs", ({ params, query: q }) => {
      const page = pageParams(q)
      const filters: Record<string, string> = {
        select: runSelect,
        automation_id: `eq.${params.id}`,
        order: "created_at.desc",
        ...page.params,
      }
      if (q.subAccountId) filters.sub_account_id = `eq.${q.subAccountId}`
      return query({ method: "GET", path: "automation_runs", params: filters }, S.Array(RunRow))
        .pipe(Effect.map((rows) => toPage(rows, page, toRun)), withDb)
    })
    .handle("run", ({ params }) =>
      Effect.gen(function* () {
        const run = yield* one({ method: "GET", path: "automation_runs", params: { select: runSelect, id: `eq.${params.id}` } }, RunRow, "Run")
        const steps = yield* query({
          method: "GET",
          path: "automation_run_steps",
          params: { select: "step_id,type,status,error,started_at,finished_at", run_id: `eq.${params.id}`, order: "started_at.asc" },
        }, S.Array(StepRow))
        return {
          ...toRun(run),
          steps: steps.map((s) => ({
            stepId: s.step_id,
            type: s.type,
            status: s.status,
            error: s.error,
            startedAt: s.started_at,
            finishedAt: s.finished_at,
          })),
        }
      }).pipe(withDb))))
