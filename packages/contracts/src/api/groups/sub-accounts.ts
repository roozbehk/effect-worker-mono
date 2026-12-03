import { UuidSchema } from "@repo/domain"
import { Schema as S } from "effect"
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { Authorization } from "../security"
import { ReadErrors, ReadOneErrors, Timestamp } from "./common"

/** A practice the agency runs. */
export const SubAccountSchema = S.Struct({
  id: S.String,
  name: S.String,
  slug: S.String,
  industry: S.String,
  timezone: S.String,
  createdAt: Timestamp,
})
export type SubAccount = typeof SubAccountSchema.Type

export const SubAccountsListSchema = S.Struct({ items: S.Array(SubAccountSchema) })

export const PracticeMemberSchema = S.Struct({
  userId: S.String,
  name: S.String,
  email: S.String,
  /** Practice Admin, Front Desk or Provider. */
  role: S.Literals(["client_admin", "client_viewer", "client_tech"]),
  joinedAt: Timestamp,
})

export const AgencyMemberSchema = S.Struct({
  userId: S.String,
  name: S.String,
  email: S.String,
  /** Owner, Admin or Staff. */
  role: S.Literals(["owner", "admin", "member"]),
  joinedAt: Timestamp,
})

export const SubAccountsGroup = HttpApiGroup.make("subAccounts")
  .add(HttpApiEndpoint.get("list", "/sub-accounts", { success: SubAccountsListSchema, error: ReadErrors }))
  .add(HttpApiEndpoint.get("get", "/sub-accounts/:id", {
    params: { id: UuidSchema },
    success: SubAccountSchema,
    error: ReadOneErrors,
  }))
  .add(HttpApiEndpoint.get("team", "/sub-accounts/:id/team", {
    params: { id: UuidSchema },
    success: S.Struct({ items: S.Array(PracticeMemberSchema) }),
    error: ReadOneErrors,
  }))
  .add(HttpApiEndpoint.get("agencyTeam", "/team", {
    success: S.Struct({ items: S.Array(AgencyMemberSchema) }),
    error: ReadErrors,
  }))
  .middleware(Authorization)
