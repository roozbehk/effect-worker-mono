import { Command, Flag } from "effect/cli"

export const root = Command.make("dental").pipe(
  Command.withDescription("Use Dental Insight from the terminal. Run `dental login` first."),
  Command.withSharedFlags({
    apiUrl: Flag.String("api-url").pipe(
      Flag.withDescription("API origin. Defaults to API_URL, then the profile's, then https://api.dentalinsight.app."),
      Flag.optional,
    ),
    profile: Flag.String("profile").pipe(
      Flag.withDescription("Saved sign-in to use, from ~/.di/token. Defaults to DI_PROFILE, then \"default\"."),
      Flag.optional,
    ),
    json: Flag.Boolean("json").pipe(Flag.withDescription("Print a JSON response"), Flag.withDefault(false)),
  }),
)
