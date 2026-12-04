import { expect, it } from "bun:test"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { BunServices } from "@effect/platform-bun"
import { Cause, ConfigProvider, Effect, Exit, Runtime, Schema } from "effect"
import { FetchHttpClient } from "effect/http"
import { TestConsole } from "effect/testing"
import { runCli } from "../src/program"

const origin = "http://api.test"
const timestamp = "2026-01-02T03:04:05.000Z"
const task = {
  id: "00000000-0000-4000-c000-000000000001", title: "Recall email", brief: "Spring", status: "idea", subAccountId: null,
  result: null, error: null, runCount: 0, lastRunAt: null, completedAt: null, createdAt: timestamp, updatedAt: timestamp,
}

const decodeJson = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown))

const invoke = (
  args: ReadonlyArray<string>,
  options: { readonly env?: Record<string, string>; readonly respond?: (request: Request) => Response } = {},
) => {
  const requests: Request[] = []
  const fetch = Object.assign(
    async (...[input, init]: Parameters<typeof globalThis.fetch>) => {
      const request = new Request(input, init)
      requests.push(request)
      if (!options.respond) throw new Error("Unexpected request")
      return options.respond(request)
    },
    { preconnect: globalThis.fetch.preconnect },
  )
  return Effect.runPromise(Effect.gen(function* () {
    const exit = yield* Effect.exit(runCli(args))
    return {
      code: Exit.isSuccess(exit) ? 0 : Runtime.getErrorExitCode(Cause.squash(exit.cause)),
      stdout: yield* TestConsole.logLines,
      stderr: yield* TestConsole.errorLines,
      requests,
    }
  }).pipe(
    Effect.provide([BunServices.layer, TestConsole.layer]),
    // Never the real ~/.di/token.
    Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({
      DI_TOKEN_FILE: join(tmpdir(), `di-cli-none-${process.pid}`, "token"),
      ...options.env,
    }))),
    Effect.provideService(FetchHttpClient.Fetch, fetch),
  ))
}

it("checks health without a token, against the flag's origin", async () => {
  const result = await invoke(["health", "--api-url", origin, "--json"], { respond: () => Response.json({ status: "ok", timestamp }) })
  expect(result.code).toBe(0)
  expect(result.requests.map(({ url }) => url)).toEqual([`${origin}/v1/health`])
  expect(result.requests[0]?.headers.get("authorization")).toBeNull()
  expect(decodeJson(result.stdout[0])).toEqual({ status: "ok", timestamp })
})

it("sends DENTAL_TOKEN as a bearer token", async () => {
  const result = await invoke(["tasks", "list", "--status", "idea", "--json"], {
    env: { API_URL: origin, DENTAL_TOKEN: "secret-token" },
    respond: () => Response.json({ items: [task], hasMore: false, nextOffset: null }),
  })
  expect(result.code).toBe(0)
  expect(result.requests[0]?.url).toBe(`${origin}/v1/tasks?status=idea`)
  expect(result.requests[0]?.headers.get("authorization")).toBe("Bearer secret-token")
  expect(result.stdout.join("\n")).not.toContain("secret-token")
})

it("validates task text before making a request", async () => {
  const result = await invoke(["tasks", "create", "--title", "", "--brief", "b"], { env: { API_URL: origin } })
  expect(result.code).toBe(2)
  expect(result.requests).toEqual([])
})

it("reports the API's refusals", async () => {
  const unauthorized = await invoke(["whoami"], {
    env: { API_URL: origin },
    respond: () => Response.json({ _tag: "Unauthorized", message: "Sign in again." }, { status: 401 }),
  })
  expect(unauthorized.code).toBe(3)
  expect(unauthorized.stderr).toEqual(["Sign in again. Run `dental login` to sign in."])

  const forbidden = await invoke(["tasks", "create", "--title", "T", "--brief", "B"], {
    env: { API_URL: origin, DENTAL_TOKEN: "t" },
    respond: () => Response.json({ _tag: "Forbidden", code: "read_only", message: "This app has read-only access." }, { status: 403 }),
  })
  expect(forbidden.code).toBe(4)
  expect(forbidden.stderr).toEqual(["This app has read-only access."])
  expect(forbidden.requests.map(({ method }) => method)).toEqual(["POST"])
})
