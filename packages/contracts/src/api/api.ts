/**
 * Dental Insight API Definition
 *
 * The public REST API at api.dentalinsight.app, served under `/v1`. Every
 * group but health takes a bearer token from a connected app.
 *
 * @module
 */
import { HttpApi, HttpApiMiddleware, OpenApi } from "effect/http-api"
import { AutomationsGroup, BillingGroup, HealthGroup, MeGroup, SubAccountsGroup, TasksGroup } from "./groups"

export class DentalApi extends HttpApi.make("DentalApi")
  .add(HealthGroup)
  .add(MeGroup)
  .add(SubAccountsGroup)
  .add(TasksGroup)
  .add(AutomationsGroup)
  .add(BillingGroup)
  .middleware(HttpApiMiddleware.ProblemDetails)
  .prefix("/v1")
  .annotate(OpenApi.Title, "Dental Insight API")
  .annotate(OpenApi.Description, "Read practices, the team, tasks, automations and credits, and add or edit tasks, as a connected app.") {}
