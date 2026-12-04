import { Effect, Logger } from "effect"
import { Command } from "effect/cli"
import { FetchHttpClient } from "effect/http"
import { version } from "../package.json"
import { automations, credits, run, subAccounts, team, usage } from "./commands/agency"
import { login, logout } from "./commands/auth"
import { health } from "./commands/health"
import { root } from "./commands/root"
import { tasks, whoami } from "./commands/tasks"
import { reportFailure } from "./errors"
import { cliPresenter } from "./output"

const command = root.pipe(Command.withSubcommands([
  login,
  logout,
  whoami,
  health,
  subAccounts,
  team,
  tasks,
  automations,
  run,
  credits,
  usage,
]))
const diagnosticLogs = Logger.layer([Logger.withConsoleError(Logger.formatSimple)])

export const runCli = (args?: ReadonlyArray<string>) =>
  (args === undefined ? Command.run(command, { version }) : Command.runWith(command, { version })(args)).pipe(
    Effect.provide([FetchHttpClient.layer, cliPresenter, diagnosticLogs]),
    Effect.catch(reportFailure),
    Effect.catchDefect(reportFailure),
  )
