import { DateTime, Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { DentalApi } from "@repo/contracts/api"

/** Liveness, with no token and no database. */
export const HealthGroupLive = HttpApiBuilder.group(DentalApi, "health", (handlers) =>
  handlers.handle("check", () => Effect.succeed({ status: "ok", timestamp: DateTime.nowUnsafe() })))
