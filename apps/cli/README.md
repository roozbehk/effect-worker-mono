# CLI

A Bun CLI for the Dental Insight API. It calls `https://api.dentalinsight.app`
unless `API_URL` or `--api-url` says otherwise. Set `DENTAL_TOKEN` to a
connected app's access token; `health` needs none.

```sh
bun apps/cli/src/index.ts health
export DENTAL_TOKEN=...
bun apps/cli/src/index.ts whoami
bun apps/cli/src/index.ts tasks list --status review --json
bun apps/cli/src/index.ts tasks create --title "Spring recall email" --brief "Draft it for Smile Center"
```

`--help`, `--version`, and shell completions work offline. `--json` prints one
schema-encoded response to stdout. Errors go to stderr. Requests have a
10-second deadline, and transient read failures retry once.

| Exit code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Unexpected failure or incompatible response |
| 2 | Invalid arguments or API configuration |
| 3 | Not signed in: the token is missing, expired or not from a connected app |
| 4 | Refused or not found |
| 5 | API unavailable or request timed out |

## Add a command

Put the command in `src/commands/`, validate arguments with the domain schemas,
call the generated `DentalApi` client through `src/services/api.ts`, and print
with the endpoint's response schema. Run `bun test apps/cli/test`.
