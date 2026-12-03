import { Command, Flag } from "effect/cli"

export const root = Command.make("dental").pipe(
  Command.withDescription("Use the Dental Insight API. Set DENTAL_TOKEN to a connected app's access token."),
  Command.withSharedFlags({
    apiUrl: Flag.String("api-url").pipe(
      Flag.withDescription("API origin. Defaults to API_URL, then https://api.dentalinsight.app."),
      Flag.optional,
    ),
    json: Flag.Boolean("json").pipe(Flag.withDescription("Print a JSON response"), Flag.withDefault(false)),
  }),
)
