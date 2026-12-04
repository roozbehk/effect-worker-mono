import { Effect, Option } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { MeSchema, Page, TaskSchema, type Task } from "@repo/contracts/api"
import { TaskBriefSchema, TaskStatusSchema, TaskTitleSchema, UuidSchema } from "@repo/domain"
import { printResult } from "../output"
import { requestApi } from "../services/api"
import { limitFlag, offsetFlag, page, pageHint, subAccountFlag } from "./common"
import { root } from "./root"

const taskLine = (task: Task) => [task.id, task.status, JSON.stringify(task.title), task.updatedAt].join("\t")

const taskDetail = (task: Task) =>
  [
    `${task.title}  (${task.status})`,
    `id: ${task.id}`,
    task.subAccountId ? `sub-account: ${task.subAccountId}` : "agency-wide",
    `updated: ${task.updatedAt}`,
    "",
    task.brief,
    ...(task.result ? ["", "Result:", task.result] : []),
    ...(task.error ? ["", `Last run failed: ${task.error}`] : []),
  ].join("\n")

const taskId = Argument.String("task-id").pipe(Argument.withDescription("The task's id"), Argument.withSchema(UuidSchema))

export const whoami = Command.make("whoami", {}, Effect.fn(function* () {
  const target = yield* root
  const me = yield* requestApi(target, (api) => api.me.get())
  yield* printResult(target.json, MeSchema, me, (me) =>
    `${me.user.email} (${me.role}) in ${me.agency.name}, through ${me.app.name} with ${me.access} access`)
})).pipe(Command.withDescription("Show who you're signed in as"))

const list = Command.make("list", {
  status: Flag.ChoiceWithValue("status", TaskStatusSchema.literals.map((s) => [s, s] as const)).pipe(
    Flag.optional,
    Flag.withDescription("Only tasks in this status"),
  ),
  subAccount: subAccountFlag,
  limit: limitFlag,
  offset: offsetFlag,
}, Effect.fn(function* ({ status, subAccount, limit, offset }) {
  const target = yield* root
  const query = {
    ...page(limit, offset),
    ...(Option.isSome(status) ? { status: status.value } : {}),
    ...(Option.isSome(subAccount) ? { subAccountId: subAccount.value } : {}),
  }
  const result = yield* requestApi(target, (api) => api.tasks.list({ query }))
  yield* printResult(target.json, Page(TaskSchema), result, (result) => result.items.length === 0
    ? "No tasks found."
    : ["ID\tSTATUS\tTITLE\tUPDATED", ...result.items.map(taskLine), ...pageHint(result)].join("\n"))
})).pipe(Command.withDescription("List tasks, newest first"))

const get = Command.make("get", { taskId }, Effect.fn(function* ({ taskId }) {
  const target = yield* root
  const task = yield* requestApi(target, (api) => api.tasks.get({ params: { id: taskId } }))
  yield* printResult(target.json, TaskSchema, task, taskDetail)
})).pipe(Command.withDescription("Show a task with Sophie's latest result"))

const create = Command.make("create", {
  title: Flag.String("title").pipe(Flag.withSchema(TaskTitleSchema), Flag.withDescription("Up to 120 characters")),
  brief: Flag.String("brief").pipe(Flag.withSchema(TaskBriefSchema), Flag.withDescription("What Sophie should do")),
  subAccount: subAccountFlag,
}, Effect.fn(function* ({ title, brief, subAccount }) {
  const target = yield* root
  const payload = { title, brief, ...(Option.isSome(subAccount) ? { subAccountId: subAccount.value } : {}) }
  const task = yield* requestApi(target, (api) => api.tasks.create({ payload }))
  yield* printResult(target.json, TaskSchema, task, (task) => `Added idea ${taskLine(task)}`)
})).pipe(Command.withDescription("Add a task as an idea"))

const update = Command.make("update", {
  taskId,
  title: Flag.String("title").pipe(Flag.withSchema(TaskTitleSchema), Flag.optional, Flag.withDescription("New title")),
  brief: Flag.String("brief").pipe(Flag.withSchema(TaskBriefSchema), Flag.optional, Flag.withDescription("New brief")),
}, Effect.fn(function* ({ taskId, title, brief }) {
  const target = yield* root
  const payload = {
    ...(Option.isSome(title) ? { title: title.value } : {}),
    ...(Option.isSome(brief) ? { brief: brief.value } : {}),
  }
  const task = yield* requestApi(target, (api) => api.tasks.update({ params: { id: taskId }, payload }))
  yield* printResult(target.json, TaskSchema, task, (task) => `Saved ${taskLine(task)}`)
})).pipe(Command.withDescription("Change a task's title or brief"))

const status = Command.make("status", {
  taskId,
  status: Argument.Literals("status", ["idea", "completed", "discarded"]).pipe(
    Argument.withDescription("idea, completed or discarded"),
  ),
}, Effect.fn(function* ({ taskId, status }) {
  const target = yield* root
  const task = yield* requestApi(target, (api) => api.tasks.setStatus({ params: { id: taskId }, payload: { status } }))
  yield* printResult(target.json, TaskSchema, task, (task) => `Moved ${taskLine(task)}`)
})).pipe(Command.withDescription("Move a task to idea, completed or discarded"))

export const tasks = Command.make("tasks").pipe(
  Command.withDescription("Read, add and edit tasks for Sophie"),
  Command.withSubcommands([list, get, create, update, status]),
)
