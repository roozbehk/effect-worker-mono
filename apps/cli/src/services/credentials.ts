import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { Config, Effect } from "effect"
import { CliFailure } from "../errors"

/**
 * Saved sign-ins, one INI section per profile, like ~/.aws/credentials:
 *
 *   [default]
 *   api_url = https://api.dentalinsight.app
 *   client_id = …
 *   access_token = …
 *   refresh_token = …
 *   expires_at = 2027-01-12T03:04:05.000Z
 *
 * The file is readable only by its owner (0600, in a 0700 directory).
 */
export interface Profile {
  readonly apiUrl: string
  readonly clientId: string
  readonly accessToken: string
  readonly refreshToken: string
  /** ISO 8601; the access token stops working then. */
  readonly expiresAt: string
}

const KEYS: Record<keyof Profile, string> = {
  apiUrl: "api_url",
  clientId: "client_id",
  accessToken: "access_token",
  refreshToken: "refresh_token",
  expiresAt: "expires_at",
}

type Sections = Map<string, Map<string, string>>

/** The credentials file: DI_TOKEN_FILE, or ~/.di/token. */
export const credentialsFile = Config.String("DI_TOKEN_FILE").pipe(Config.withDefault(join(homedir(), ".di", "token")))

/** The profile to use: DI_PROFILE, or "default". */
export const profileName = Config.String("DI_PROFILE").pipe(Config.withDefault("default"))

const PROFILE_NAME = /^[A-Za-z0-9._-]{1,64}$/

export const checkProfileName = (name: string) =>
  PROFILE_NAME.test(name)
    ? Effect.succeed(name)
    : Effect.fail(new CliFailure({ exitCode: 2, message: "Use a profile name of letters, digits, dots, dashes or underscores." }))

export const parse = (text: string): Sections => {
  const sections: Sections = new Map()
  let current: Map<string, string> | undefined
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (line === "" || line.startsWith("#") || line.startsWith(";")) continue
    const header = /^\[(.+)\]$/.exec(line)
    if (header) {
      current = new Map()
      sections.set(header[1]!.trim(), current)
      continue
    }
    const eq = line.indexOf("=")
    if (current && eq > 0) current.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim())
  }
  return sections
}

export const serialize = (sections: Sections) =>
  [...sections].map(([name, values]) =>
    [`[${name}]`, ...[...values].map(([key, value]) => `${key} = ${value}`)].join("\n")
  ).join("\n\n") + "\n"

const fileError = (action: string) => () =>
  new CliFailure({ exitCode: 1, message: `Couldn't ${action} the credentials file.` })

const readSections = (file: string) =>
  Effect.tryPromise({
    try: async () => {
      try {
        return parse(await readFile(file, "utf8"))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Map() as Sections
        throw error
      }
    },
    catch: fileError("read"),
  })

const writeSections = (file: string, sections: Sections) =>
  Effect.tryPromise({
    try: async () => {
      if (sections.size === 0) {
        await rm(file, { force: true })
        return
      }
      await mkdir(dirname(file), { recursive: true, mode: 0o700 })
      // Write beside it, then rename, so a crash never leaves half a file.
      const temp = `${file}.${process.pid}.tmp`
      await writeFile(temp, serialize(sections), { mode: 0o600 })
      await chmod(temp, 0o600)
      await rename(temp, file)
    },
    catch: fileError("save"),
  })

export const readProfile = (name: string) =>
  Effect.gen(function* () {
    const sections = yield* readSections(yield* credentialsFile)
    const values = sections.get(name)
    if (!values) return undefined
    const profile = Object.fromEntries(
      Object.entries(KEYS).map(([field, key]) => [field, values.get(key) ?? ""]),
    ) as unknown as Profile
    return profile.accessToken ? profile : undefined
  })

export const saveProfile = (name: string, profile: Profile) =>
  Effect.gen(function* () {
    const file = yield* credentialsFile
    const sections = yield* readSections(file)
    sections.set(name, new Map(Object.entries(KEYS).map(([field, key]) => [key, profile[field as keyof Profile]])))
    yield* writeSections(file, sections)
  })

/** Removes a profile. Returns whether it was there. */
export const removeProfile = (name: string) =>
  Effect.gen(function* () {
    const file = yield* credentialsFile
    const sections = yield* readSections(file)
    const had = sections.delete(name)
    if (had) yield* writeSections(file, sections)
    return had
  })
