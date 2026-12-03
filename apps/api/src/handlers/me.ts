import { DentalApi } from "@repo/contracts/api"
import { Caller } from "@repo/domain"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { currentGrant, makeWithDb } from "@/services/db"

export const MeGroupLive = HttpApiBuilder.group(DentalApi, "me", (handlers) =>
  Effect.map(makeWithDb, (withDb) =>
  handlers.handle("get", () =>
    Effect.gen(function* () {
      const caller = yield* Caller
      const grant = yield* currentGrant
      return {
        user: { id: caller.userId, email: caller.email },
        app: { clientId: grant.client_id, name: grant.client_name },
        agency: { id: grant.agency_id, name: grant.agency_name },
        role: grant.role,
        access: grant.access,
      }
    }).pipe(withDb))))
