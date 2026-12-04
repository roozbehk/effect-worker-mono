import { Effect, Option, Schema } from "effect"
import { Argument, Command } from "effect/cli"
import {
  AgencyMemberSchema,
  AutomationDetailSchema,
  AutomationSchema,
  JobSchema,
  Page,
  PracticeMemberSchema,
  RunDetailSchema,
  RunSchema,
  SubAccountCreditsSchema,
  SubAccountSchema,
  SubAccountsListSchema,
} from "@repo/contracts/api"
import { UuidSchema } from "@repo/domain"
import { printResult } from "../output"
import { requestApi } from "../services/api"
import { limitFlag, offsetFlag, page, pageHint, subAccountFlag } from "./common"
import { root } from "./root"

const id = (name: string, what: string) =>
  Argument.String(name).pipe(Argument.withDescription(`The ${what}'s id`), Argument.withSchema(UuidSchema))

const table = (header: string, rows: ReadonlyArray<string>, empty: string, more: ReadonlyArray<string> = []) =>
  rows.length === 0 ? empty : [header, ...rows, ...more].join("\n")

// ---------- Sub-accounts ----------

const subAccountsList = Command.make("list", {}, Effect.fn(function* () {
  const target = yield* root
  const result = yield* requestApi(target, (api) => api.subAccounts.list())
  yield* printResult(target.json, SubAccountsListSchema, result, ({ items }) =>
    table("ID\tNAME\tSLUG\tTIMEZONE", items.map((s) => [s.id, JSON.stringify(s.name), s.slug, s.timezone].join("\t")), "No sub-accounts."))
})).pipe(Command.withDescription("List the agency's sub-accounts (practices)"))

const subAccountsGet = Command.make("get", { subAccountId: id("sub-account-id", "sub-account") }, Effect.fn(function* ({ subAccountId }) {
  const target = yield* root
  const result = yield* requestApi(target, (api) => api.subAccounts.get({ params: { id: subAccountId } }))
  yield* printResult(target.json, SubAccountSchema, result, (s) =>
    [s.name, `id: ${s.id}`, `slug: ${s.slug}`, `industry: ${s.industry || "-"}`, `timezone: ${s.timezone}`].join("\n"))
})).pipe(Command.withDescription("Show one sub-account"))

const subAccountsTeam = Command.make("team", { subAccountId: id("sub-account-id", "sub-account") }, Effect.fn(function* ({ subAccountId }) {
  const target = yield* root
  const result = yield* requestApi(target, (api) => api.subAccounts.team({ params: { id: subAccountId } }))
  yield* printResult(target.json, Schema.Struct({ items: Schema.Array(PracticeMemberSchema) }), result, ({ items }) =>
    table("EMAIL\tNAME\tROLE", items.map((m) => [m.email, JSON.stringify(m.name), m.role].join("\t")), "No one in this practice yet."))
})).pipe(Command.withDescription("List a practice's own people"))

export const subAccounts = Command.make("sub-accounts").pipe(
  Command.withDescription("Read the agency's sub-accounts (practices)"),
  Command.withSubcommands([subAccountsList, subAccountsGet, subAccountsTeam]),
)

export const team = Command.make("team", {}, Effect.fn(function* () {
  const target = yield* root
  const result = yield* requestApi(target, (api) => api.subAccounts.agencyTeam())
  yield* printResult(target.json, Schema.Struct({ items: Schema.Array(AgencyMemberSchema) }), result, ({ items }) =>
    table("EMAIL\tNAME\tROLE", items.map((m) => [m.email, JSON.stringify(m.name), m.role].join("\t")), "No team members."))
})).pipe(Command.withDescription("List the agency's team"))

// ---------- Automations ----------

const automationsList = Command.make("list", { limit: limitFlag, offset: offsetFlag }, Effect.fn(function* ({ limit, offset }) {
  const target = yield* root
  const result = yield* requestApi(target, (api) => api.automations.list({ query: page(limit, offset) }))
  yield* printResult(target.json, Page(AutomationSchema), result, (result) =>
    table(
      "ID\tNAME\tVERSION\tUPDATED",
      result.items.map((a) => [a.id, JSON.stringify(a.name), a.latestVersion, a.updatedAt].join("\t")),
      "No automations.",
      pageHint(result),
    ))
})).pipe(Command.withDescription("List automations"))

const automationsGet = Command.make("get", { automationId: id("automation-id", "automation") }, Effect.fn(function* ({ automationId }) {
  const target = yield* root
  const result = yield* requestApi(target, (api) => api.automations.get({ params: { id: automationId } }))
  yield* printResult(target.json, AutomationDetailSchema, result, (a) =>
    [
      `${a.name}  (version ${a.latestVersion})`,
      `id: ${a.id}`,
      a.description,
      "",
      `Assigned to ${a.assignments.length} sub-account${a.assignments.length === 1 ? "" : "s"}:`,
      ...a.assignments.map((s) => `  ${s.subAccountId}  v${s.version}  ${s.enabled ? "on" : "off"}`),
    ].join("\n"))
})).pipe(Command.withDescription("Show an automation and where it's assigned"))

const automationsRuns = Command.make("runs", {
  automationId: id("automation-id", "automation"),
  subAccount: subAccountFlag,
  limit: limitFlag,
  offset: offsetFlag,
}, Effect.fn(function* ({ automationId, subAccount, limit, offset }) {
  const target = yield* root
  const query = { ...page(limit, offset), ...(Option.isSome(subAccount) ? { subAccountId: subAccount.value } : {}) }
  const result = yield* requestApi(target, (api) => api.automations.runs({ params: { id: automationId }, query }))
  yield* printResult(target.json, Page(RunSchema), result, (result) =>
    table(
      "ID\tSTATUS\tSUB-ACCOUNT\tSTARTED",
      result.items.map((r) => [r.id, r.status, r.subAccountId, r.createdAt].join("\t")),
      "No runs.",
      pageHint(result),
    ))
})).pipe(Command.withDescription("List an automation's runs, newest first"))

export const automations = Command.make("automations").pipe(
  Command.withDescription("Read automations and their runs"),
  Command.withSubcommands([automationsList, automationsGet, automationsRuns]),
)

export const run = Command.make("run", { runId: id("run-id", "run") }, Effect.fn(function* ({ runId }) {
  const target = yield* root
  const result = yield* requestApi(target, (api) => api.automations.run({ params: { id: runId } }))
  yield* printResult(target.json, RunDetailSchema, result, (r) =>
    [
      `Run ${r.id}  (${r.status})`,
      `automation: ${r.automationId}  v${r.version}`,
      `sub-account: ${r.subAccountId}`,
      ...(r.error ? [`error: ${r.error}`] : []),
      "",
      ...r.steps.map((s) => `  ${s.status.padEnd(10)} ${s.type}  ${s.stepId}${s.error ? `  ${s.error}` : ""}`),
    ].join("\n"))
})).pipe(Command.withDescription("Show one automation run and its steps"))

// ---------- Credits and usage ----------

export const credits = Command.make("credits", {}, Effect.fn(function* () {
  const target = yield* root
  const result = yield* requestApi(target, (api) => api.billing.credits())
  yield* printResult(target.json, Schema.Struct({ items: Schema.Array(SubAccountCreditsSchema) }), result, ({ items }) =>
    table(
      "SUB-ACCOUNT\tBALANCE\tREBILLING",
      items.map((c) => [c.subAccountId, c.balance, c.rebillingEnabled ? "on" : "off"].join("\t")),
      "No credit balances.",
    ))
})).pipe(Command.withDescription("Show each practice's credit balance"))

export const usage = Command.make("usage", { subAccount: subAccountFlag, limit: limitFlag, offset: offsetFlag }, Effect.fn(
  function* ({ subAccount, limit, offset }) {
    const target = yield* root
    const query = { ...page(limit, offset), ...(Option.isSome(subAccount) ? { subAccountId: subAccount.value } : {}) }
    const result = yield* requestApi(target, (api) => api.billing.usage({ query }))
    yield* printResult(target.json, Page(JobSchema), result, (result) =>
      table(
        "WHEN\tTOOL\tSTATUS\tCREDITS",
        result.items.map((j) => [j.createdAt, j.tool, j.status, j.credits].join("\t")),
        "No AI jobs yet.",
        pageHint(result),
      ))
  },
)).pipe(Command.withDescription("List recent AI jobs and the credits they used"))
