# MCP Worker

Dental Insight's MCP server at `https://mcp.dentalinsight.app/mcp`
(Streamable HTTP, protocol revision `2026-07-28`, sessionless).

## How clients connect

1. A client calls `/mcp` without a token and gets `401` with
   `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp"`.
2. The metadata names this Worker as the authorization server. Its
   `/.well-known/oauth-authorization-server`, `/oauth/register`,
   `/oauth/authorize` and `/oauth/token` forward to Supabase Auth server-side
   (`@repo/supabase` authorization-server), so clients only ever see
   `mcp.dentalinsight.app` and `dentalinsight.app`, never the Supabase address.
3. `/oauth/authorize` sends the browser straight to
   `dentalinsight.app/oauth/consent`, where an agency Owner or Admin picks
   **Read only** or **Read and write** and allows it. The client gets a
   Supabase access token with a `client_id`.
4. Each MCP request is verified here, and each tool calls the API with the
   same token, over the `API` service binding.

People connect from Settings > Connected apps in dentalinsight.app, which shows
the link and the steps for ChatGPT, Claude and Claude Code.

## Tools

| Tool | Access |
| --- | --- |
| `whoami`, `list_sub_accounts`, `get_sub_account`, `list_team` | read |
| `list_tasks`, `get_task` | read |
| `create_task`, `update_task`, `set_task_status` | read and write (ideas, completed, discarded; never a paid run) |
| `list_automations`, `get_automation`, `list_automation_runs`, `get_run` | read |
| `get_credits`, `get_usage` | read |

Arguments are validated before the API call. Tool errors carry the API's own
caller-safe message, or a generic outage message.

## Local development

Copy `.dev.vars.example` to `.dev.vars`, run the API (`bun run --filter api dev`)
and this Worker (`bun run --filter mcp dev`), then:

```sh
claude mcp add --transport http dental http://127.0.0.1:8788/mcp
```

Locally there is no service binding, so the Worker calls `API_URL`.

## Deployment

Deploy `dentalinsight-api` first, then `bun run --filter mcp deploy`. The
custom domain `mcp.dentalinsight.app` and the `API` binding are in
`wrangler.jsonc`.

## Tests

```sh
bun test apps/mcp/test
bun run --filter mcp check
bun run --filter mcp build
```
