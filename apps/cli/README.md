# CLI

`dental` uses Dental Insight from the terminal, through `https://api.dentalinsight.app`.

## Install

```sh
cd apps/cli && bun link   # puts `dental` on your PATH (Bun 1.4+)
```

Or run it in place: `bun apps/cli/src/index.ts <command>`.

## Sign in

```sh
dental login                      # opens the browser; an Owner or Admin picks Read only or Read and write
dental whoami
dental logout
```

`dental login` signs in the way ChatGPT and Claude do. It registers as an OAuth
client, opens Dental Insight's consent page, and receives the code on a
one-off server on `127.0.0.1` (PKCE). The token is saved to `~/.di/token`, one
section per profile like `~/.aws/credentials`, readable only by you (0600 in a
0700 directory). Access tokens last an hour; the CLI refreshes them on its own
and saves the new ones. It shows up in Settings › Connected apps as
"Dental Insight CLI", where you can disconnect it.

- `--profile <name>` or `DI_PROFILE` picks a saved sign-in (default: `default`).
- `DI_TOKEN_FILE` moves the file.
- `DENTAL_TOKEN` overrides the saved token, for scripts and CI.
- A profile's token is only ever sent to the API it signed in to.

## Commands

```sh
dental sub-accounts list | get <id> | team <id>
dental team
dental tasks list [--status review] [--sub-account <id>] [--limit 20] [--offset 20]
dental tasks get <id>
dental tasks create --title "Spring recall email" --brief "Draft it for Smile Center" [--sub-account <id>]
dental tasks update <id> [--title …] [--brief …]
dental tasks status <id> idea|completed|discarded
dental automations list | get <id> | runs <id>
dental run <run-id>
dental credits
dental usage [--sub-account <id>]
dental health
```

Every command takes `--json` (one schema-encoded response on stdout) and
`--api-url`. Errors go to stderr. Requests have a 10-second deadline, and
transient read failures retry once.

| Exit code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Unexpected failure or incompatible response |
| 2 | Invalid arguments or API configuration |
| 3 | Not signed in, or the sign-in expired or was disconnected: run `dental login` |
| 4 | Refused or not found |
| 5 | API unavailable or request timed out |

## Add a command

Put the command in `src/commands/`, validate arguments with the domain schemas,
call the generated `DentalApi` client through `requestApi` in
`src/services/api.ts`, and print with the endpoint's response schema. Run
`bun test apps/cli/test`; the tests never touch your real `~/.di/token`.
