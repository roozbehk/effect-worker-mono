import {
  AgencyMemberSchema,
  AutomationDetailSchema,
  AutomationSchema,
  JobSchema,
  MeSchema,
  Page,
  PAGE_LIMIT_MAX,
  PracticeMemberSchema,
  RunDetailSchema,
  RunSchema,
  SubAccountCreditsSchema,
  SubAccountSchema,
  TaskSchema,
} from "@repo/contracts/api"
import {
  Caller,
  SettableTaskStatusSchema,
  TaskBriefSchema,
  TaskStatusSchema,
  TaskTitleSchema,
  UuidSchema,
} from "@repo/domain"
import { Effect, Layer, Schema as S } from "effect"
import { McpServer, Tool, Toolkit } from "effect/ai"
import { ApiCaller, ToolError } from "../services/api"

const Limit = S.Int.check(S.isBetween({ minimum: 1, maximum: PAGE_LIMIT_MAX }))
const Offset = S.Int.check(S.isBetween({ minimum: 0, maximum: 100_000 }))
const PageParams = {
  limit: S.optional(Limit).annotate({ description: `How many to return, 1 to ${PAGE_LIMIT_MAX} (default 50).` }),
  offset: S.optional(Offset).annotate({ description: "How many to skip: the previous page's nextOffset." }),
}
const Id = (what: string) => UuidSchema.annotate({ description: `The ${what}'s id.` })

// Annotations don't change a tool's type, so the helpers keep it.
const read = <T extends Tool.Any>(tool: T): T => tool.annotate(Tool.Readonly, true).annotate(Tool.Strict, true) as T
const write = <T extends Tool.Any>(tool: T, idempotent = false): T =>
  tool.annotate(Tool.Readonly, false).annotate(Tool.Destructive, false).annotate(Tool.Idempotent, idempotent)
    .annotate(Tool.Strict, true) as T

const common = { failure: ToolError, dependencies: [Caller] as [typeof Caller] }

export const DentalTools = Toolkit.make(
  read(Tool.make("whoami", {
    description:
      "Who you're acting as in Dental Insight: the person, their agency, their role and this app's access (read, or read_write to add and edit tasks). Call it first.",
    success: MeSchema,
    ...common,
  })),
  read(Tool.make("list_sub_accounts", {
    description: "List the agency's sub-accounts: the dental practices it runs marketing for. Use their ids with the other tools.",
    success: S.Struct({ items: S.Array(SubAccountSchema) }),
    ...common,
  })),
  read(Tool.make("get_sub_account", {
    description: "Get one sub-account (practice) by id.",
    parameters: S.Struct({ subAccountId: Id("sub-account") }),
    success: SubAccountSchema,
    ...common,
  })),
  read(Tool.make("list_team", {
    description:
      "List the agency's team (Owners, Admins and Staff), or, with subAccountId, a practice's own people (Practice Admin, Front Desk, Provider).",
    parameters: S.Struct({ subAccountId: S.optional(Id("sub-account")) }),
    success: S.Struct({ items: S.Array(S.Union([AgencyMemberSchema, PracticeMemberSchema])) }),
    ...common,
  })),
  read(Tool.make("list_tasks", {
    description:
      "List the agency's tasks for Sophie, its AI teammate, newest first. Filter by status (idea, queued, running, review, completed, failed, discarded) or sub-account. Tasks in review hold Sophie's result.",
    parameters: S.Struct({
      status: S.optional(TaskStatusSchema),
      subAccountId: S.optional(Id("sub-account")),
      ...PageParams,
    }),
    success: Page(TaskSchema),
    ...common,
  })),
  read(Tool.make("get_task", {
    description: "Get one task, with Sophie's latest result or error.",
    parameters: S.Struct({ taskId: Id("task") }),
    success: TaskSchema,
    ...common,
  })),
  write(Tool.make("create_task", {
    description:
      "Add a task as an idea on the agency's Tasks board, optionally about one practice. It doesn't run: someone starts it in Dental Insight, which spends a credit. Needs read_write access.",
    parameters: S.Struct({
      title: TaskTitleSchema.annotate({ description: "A short title, up to 120 characters." }),
      brief: TaskBriefSchema.annotate({ description: "What Sophie should do, up to 4,000 characters." }),
      subAccountId: S.optional(Id("sub-account")),
    }),
    success: TaskSchema,
    ...common,
  })),
  write(Tool.make("update_task", {
    description: "Change a task's title or brief. Not while Sophie is working on it (queued or running). Needs read_write access.",
    parameters: S.Struct({
      taskId: Id("task"),
      title: S.optional(TaskTitleSchema),
      brief: S.optional(TaskBriefSchema),
    }),
    success: TaskSchema,
    ...common,
  }), true),
  write(Tool.make("set_task_status", {
    description:
      "Move a task to idea, completed or discarded. Starting a run (queued) is only possible in Dental Insight. Needs read_write access.",
    parameters: S.Struct({ taskId: Id("task"), status: SettableTaskStatusSchema }),
    success: TaskSchema,
    ...common,
  }), true),
  read(Tool.make("list_automations", {
    description: "List the agency's automations (a trigger plus steps), most recently changed first.",
    parameters: S.Struct(PageParams),
    success: Page(AutomationSchema),
    ...common,
  })),
  read(Tool.make("get_automation", {
    description: "Get an automation's published definition and the practices it's assigned to.",
    parameters: S.Struct({ automationId: Id("automation") }),
    success: AutomationDetailSchema,
    ...common,
  })),
  read(Tool.make("list_automation_runs", {
    description: "List an automation's runs, newest first, optionally for one practice.",
    parameters: S.Struct({ automationId: Id("automation"), subAccountId: S.optional(Id("sub-account")), ...PageParams }),
    success: Page(RunSchema),
    ...common,
  })),
  read(Tool.make("get_run", {
    description: "Get one automation run with its steps, to see what happened or why it failed.",
    parameters: S.Struct({ runId: Id("run") }),
    success: RunDetailSchema,
    ...common,
  })),
  read(Tool.make("get_credits", {
    description: "Each practice's credit balance, for practices the agency rebills.",
    success: S.Struct({ items: S.Array(SubAccountCreditsSchema) }),
    ...common,
  })),
  read(Tool.make("get_usage", {
    description: "Recent AI jobs and the credits each used, newest first, optionally for one practice.",
    parameters: S.Struct({ subAccountId: S.optional(Id("sub-account")), ...PageParams }),
    success: Page(JobSchema),
    ...common,
  })),
)

const handlers = DentalTools.toLayer(Effect.gen(function* () {
  const { call } = yield* ApiCaller
  return DentalTools.of({
    whoami: () => call((api) => api.me.get()),
    list_sub_accounts: () => call((api) => api.subAccounts.list()),
    get_sub_account: ({ subAccountId }) => call((api) => api.subAccounts.get({ params: { id: subAccountId } })),
    list_team: ({ subAccountId }) =>
      subAccountId
        ? call((api) => api.subAccounts.team({ params: { id: subAccountId } }))
        : call((api) => api.subAccounts.agencyTeam()),
    list_tasks: (query) => call((api) => api.tasks.list({ query })),
    get_task: ({ taskId }) => call((api) => api.tasks.get({ params: { id: taskId } })),
    create_task: (payload) => call((api) => api.tasks.create({ payload })),
    update_task: ({ taskId, ...payload }) => call((api) => api.tasks.update({ params: { id: taskId }, payload })),
    set_task_status: ({ taskId, status }) =>
      call((api) => api.tasks.setStatus({ params: { id: taskId }, payload: { status } })),
    list_automations: (query) => call((api) => api.automations.list({ query })),
    get_automation: ({ automationId }) => call((api) => api.automations.get({ params: { id: automationId } })),
    list_automation_runs: ({ automationId, ...query }) =>
      call((api) => api.automations.runs({ params: { id: automationId }, query })),
    get_run: ({ runId }) => call((api) => api.automations.run({ params: { id: runId } })),
    get_credits: () => call((api) => api.billing.credits()),
    get_usage: (query) => call((api) => api.billing.usage({ query })),
  })
}))

export const DentalToolsLive = McpServer.toolkit(DentalTools).pipe(Layer.provide(handlers))
