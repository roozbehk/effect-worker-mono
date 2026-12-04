import { Console, Effect } from "effect"
import { Command } from "effect/cli"
import { credentialsFile, readProfile, removeProfile, saveProfile } from "../services/credentials"
import { resolveOrigin, resolveProfileName } from "../services/api"
import { login as signIn } from "../services/oauth"
import { root } from "./root"

export const login = Command.make("login", {}, Effect.fn(function* () {
  const target = yield* root
  const name = yield* resolveProfileName(target)
  const apiUrl = yield* resolveOrigin(target, yield* readProfile(name))
  const profile = yield* signIn(apiUrl)
  yield* saveProfile(name, profile)
  yield* Console.log(`Signed in. Saved to ${yield* credentialsFile} as [${name}].`)
})).pipe(Command.withDescription("Sign in through the browser and save the token to ~/.di/token"))

export const logout = Command.make("logout", {}, Effect.fn(function* () {
  const target = yield* root
  const name = yield* resolveProfileName(target)
  const removed = yield* removeProfile(name)
  yield* Console.log(
    removed
      ? `Signed out of [${name}]. To disconnect the CLI everywhere, use Settings › Connected apps in Dental Insight.`
      : `No sign-in saved as [${name}].`,
  )
})).pipe(Command.withDescription("Forget the saved token for this profile"))
