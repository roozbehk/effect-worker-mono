import { Effect, Option } from "effect"
import { Command, Flag } from "effect/cli"
import { MeSchema, Page, TaskSchema, type Task } from "@repo/contracts/api"
import { TaskBriefSchema, TaskStatusSchema, TaskTitleSchema } from "@repo/domain"
import { printResult } from "../output"
import { requestApi } from "../services/api"
import { root } from "./root"

const taskLine = (task: Task) => [task.id, task.status, JSON.stringify(task.title), task.updatedAt].join("\t")

export const whoami = Command.make("whoami", {}, Effect.fn(function* () {
  const { apiUrl, json } = yield* root
  const me = yield* requestApi(apiUrl, (api) => api.me.get())
  yield* printResult(json, MeSchema, me, (me) =>
    `${me.user.email} (${me.role}) in ${me.agency.name}, through ${me.app.name} with ${me.access} access`)
})).pipe(Command.withDescription("Show who the token acts as"))

const list = Command.make("list", {
  status: Flag.ChoiceWithValue("status", TaskStatusSchema.literals.map((s) => [s, s] as const)).pipe(
    Flag.optional,
    Flag.withDescription("Only tasks in this status"),
  ),
}, Effect.fn(function* ({ status }) {
  const { apiUrl, json } = yield* root
  const page = yield* requestApi(apiUrl, (api) => api.tasks.list({ query: Option.isSome(status) ? { status: status.value } : {} }))
  yield* printResult(json, Page(TaskSchema), page, ({ items }) => items.length === 0
    ? "No tasks found."
    : ["ID\tSTATUS\tTITLE\tUPDATED", ...items.map(taskLine)].join("\n"))
})).pipe(Command.withDescription("List tasks, newest first"))

const create = Command.make("create", {
  title: Flag.String("title").pipe(Flag.withSchema(TaskTitleSchema), Flag.withDescription("Up to 120 characters")),
  brief: Flag.String("brief").pipe(Flag.withSchema(TaskBriefSchema), Flag.withDescription("What Sophie should do")),
}, Effect.fn(function* (payload) {
  const { apiUrl, json } = yield* root
  const task = yield* requestApi(apiUrl, (api) => api.tasks.create({ payload }))
  yield* printResult(json, TaskSchema, task, (task) => `Added idea ${taskLine(task)}`)
})).pipe(Command.withDescription("Add a task as an idea"))

export const tasks = Command.make("tasks").pipe(
  Command.withDescription("Read and add tasks"),
  Command.withSubcommands([list, create]),
)
