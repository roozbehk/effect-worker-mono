import { DentalApi } from "@repo/contracts/api"
import { Effect, Schema as S } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { pageParams, makeWithDb, query, toPage } from "@/services/db"

const CreditsRow = S.Struct({ sub_account_id: S.String, balance: S.Number, rebilling_enabled: S.Boolean, updated_at: S.String })
const JobRow = S.Struct({
  id: S.String,
  tool: S.String,
  status: S.String,
  credits: S.Number,
  sub_account_id: S.NullOr(S.String),
  user_id: S.NullOr(S.String),
  created_at: S.String,
  finished_at: S.NullOr(S.String),
})

export const BillingGroupLive = HttpApiBuilder.group(DentalApi, "billing", (handlers) =>
  Effect.map(makeWithDb, (withDb) =>
  handlers
    .handle("credits", () =>
      query({
        method: "GET",
        path: "sub_account_billing",
        params: { select: "sub_account_id,balance,rebilling_enabled,updated_at", order: "sub_account_id.asc" },
      }, S.Array(CreditsRow)).pipe(
        Effect.map((rows) => ({
          items: rows.map((r) => ({
            subAccountId: r.sub_account_id,
            balance: r.balance,
            rebillingEnabled: r.rebilling_enabled,
            updatedAt: r.updated_at,
          })),
        })),
        withDb,
      ))
    .handle("usage", ({ query: q }) => {
      const page = pageParams(q)
      const params: Record<string, string> = {
        select: "id,tool,status,credits,sub_account_id,user_id,created_at,finished_at",
        order: "created_at.desc",
        ...page.params,
      }
      if (q.subAccountId) params.sub_account_id = `eq.${q.subAccountId}`
      return query({ method: "GET", path: "jobs", params }, S.Array(JobRow)).pipe(
        Effect.map((rows) =>
          toPage(rows, page, (r) => ({
            id: r.id,
            tool: r.tool,
            status: r.status,
            credits: r.credits,
            subAccountId: r.sub_account_id,
            userId: r.user_id,
            createdAt: r.created_at,
            finishedAt: r.finished_at,
          }))
        ),
        withDb,
      )
    })))
