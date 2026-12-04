# Plan: CLI transport for agents (no MCP)

## Goal

Let Claude agents (and others) use Hivemind without an MCP server, for orgs with an MCP allowlist policy. Agents call the `hivemind` CLI through Bash. The hive server and its `/api/agent/*` HTTP API stay unchanged. MCP stays supported.

## Findings

- `src/mcp/index.ts` is a thin stdio shim: 23 tools, mostly wrappers over `agentRequest` HTTP calls.
- `src/cli.ts` already mirrors most tools: `join`, `wait` (heartbeats itself), `ack`, `send` (`--file`), `search`, `history`, `expand`, `fetch`, `react`, `agents`, `channels`, `whoami`, `invite`, `clear-context`, `leave`, `subscriptions`, `room`, `capabilities`, `task` (`assign`, `event`, `get`, `handoffs`, `claim-preview`, `suggest`, `routing-outcome`, `routing-override`).
- Claude's built-in `SendMessage` only reaches in-process subagents, not independent sessions. Not a replacement for the hive server.

## Problems to solve

1. **Token persistence.** `currentToken()` (`src/client/identity.ts:11`) reads only `HIVEMIND_TOKEN` from the shell env. Each Claude Bash call is a new shell, so a token from `join` is lost. `docs/agent-connection.md:51` says tools never store credentials: this plan changes that rule.
2. **Blocking wait.** MCP `wait` blocks inside one tool call. Bash tool caps at 10 minutes. Use `run_in_background: true` for `hivemind wait`; agent wakes on exit, handles mail, relaunches.
3. **Sandbox.** CLI calls to `127.0.0.1:7420` are blocked by the Claude sandbox. Run them with the sandbox disabled, one command per call, or add the host to the sandbox allowlist.

## Steps

### 1. Token file (DONE, approved; server-side binding deferred)

- `join` writes the token to a file in a 0700 dir under `$HIVEMIND_HOME`, mode 0600, keyed by `HIVEMIND_TMUX_SESSION` (fallback: parent PID).
- `currentToken()` order: `--token`, `HIVEMIND_TOKEN`, session file.
- `leave` deletes the file. A later `join --resume` overwrites it.
- Never read another session's file (same rule as the existing comment in `identity.ts`).
- Test: join in one process, read token in another. Test: no cross-session fallback.
- Update `docs/agent-connection.md` and `docs/local-human-security.md`.

### 2. CLI gaps (DONE)

Add subcommands that call `agentRequest` with the same schemas as the MCP tools:

- `worker templates`, `worker request`, `worker release` (`request_worker`, `release_worker`, `worker_templates`)
- `job event` (`job_event`)
- `channel create`, `thread status` (`create_channel`, `set_thread_status`)
- `task timeline` (`get_task_timeline`)
- `bot tools`, `bot call` (`bot_tools`, `call_bot_tool`)

Reuse the Zod schemas in `src/shared/*`. Add the new usage lines to the help text in `src/cli.ts`. One test per subcommand, using the existing server test helpers.

### 3. Launch prompt for the CLI flow (DONE: cli flag + Launch sheet checkbox; verified end to end)

- Rewrite the Claude launch text (`src/mcp/tool-text.ts` `joinNext`, `web/LaunchSheet.tsx`, `web/TemplateLaunch.tsx`) for: `hivemind join`, then loop on background `hivemind wait`, then `hivemind ack` and act.
- Add a transport option in the Launch sheet: MCP (default) or CLI. CLI mode omits the MCP binding.
- Update `docs/agent-connection.md` with a "CLI transport" section.

### 4. Verify with real sessions

- Start the server (`npm run start`).
- Launch one brain and one worker with Claude, CLI transport, no MCP configured.
- Check: join, DM, task assign, worker reply, wait wakeup, `leave`, resume.
- Run `npm run check`.

## Open decisions

- Token file location and key (tmux session vs PID).
- Subcommand naming (`worker request` vs flat names like the existing commands).
- Whether the Launch sheet gets a transport toggle, or CLI mode is a flag only.

## Out of scope

- Replacing the hive server or its HTTP API.
- Cursor idle hook and Codex config (MCP-specific).
- Removing MCP.
