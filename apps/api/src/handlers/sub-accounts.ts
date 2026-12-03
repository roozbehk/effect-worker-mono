import { DentalApi } from "@repo/contracts/api"
import { Effect, Schema as S } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { one, makeWithDb, query } from "@/services/db"

const Row = S.Struct({
  id: S.String,
  name: S.String,
  slug: S.String,
  industry: S.String,
  timezone: S.String,
  created_at: S.String,
})
const select = "id,name,slug,industry,timezone,created_at"
const toSubAccount = (r: typeof Row.Type) => ({
  id: r.id,
  name: r.name,
  slug: r.slug,
  industry: r.industry,
  timezone: r.timezone,
  createdAt: r.created_at,
})

const PracticeRow = S.Struct({
  user_id: S.String,
  full_name: S.String,
  email: S.String,
  role: S.Literals(["client_admin", "client_viewer", "client_tech"]),
  joined_at: S.String,
})
const AgencyRow = S.Struct({
  user_id: S.String,
  full_name: S.String,
  email: S.String,
  role: S.Literals(["owner", "admin", "member"]),
  joined_at: S.String,
})
const toMember = <R>(m: { user_id: string; full_name: string; email: string; role: R; joined_at: string }) => ({
  userId: m.user_id,
  name: m.full_name,
  email: m.email,
  role: m.role,
  joinedAt: m.joined_at,
})

const getSubAccount = (id: string) =>
  one({ method: "GET", path: "sub_accounts", params: { select, id: `eq.${id}`, deleted_at: "is.null" } }, Row, "Sub-account")

export const SubAccountsGroupLive = HttpApiBuilder.group(DentalApi, "subAccounts", (handlers) =>
  Effect.map(makeWithDb, (withDb) =>
  handlers
    .handle("list", () =>
      query({ method: "GET", path: "sub_accounts", params: { select, deleted_at: "is.null", order: "name.asc" } }, S.Array(Row))
        .pipe(Effect.map((rows) => ({ items: rows.map(toSubAccount) })), withDb))
    .handle("get", ({ params }) => getSubAccount(params.id).pipe(Effect.map(toSubAccount), withDb))
    .handle("team", ({ params }) =>
      getSubAccount(params.id).pipe(
        Effect.andThen(query(
          { method: "POST", path: "rpc/oauth_sub_account_team", body: { _sub_account_id: params.id } },
          S.Array(PracticeRow),
        )),
        Effect.map((rows) => ({ items: rows.map(toMember) })),
        withDb,
      ))
    .handle("agencyTeam", () =>
      query({ method: "POST", path: "rpc/oauth_agency_team", body: {} }, S.Array(AgencyRow))
        .pipe(Effect.map((rows) => ({ items: rows.map(toMember) })), withDb))))
