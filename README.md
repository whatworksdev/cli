# WhatWorks

Author: WhatWorks · Homepage: https://whatworks.dev · Contact: info@whatworks.dev

Set up WhatWorks for every supported CLI found on PATH: Codex and Claude Code.
Requires Node.js 22 or newer and at least one of those clients.

```sh
npx -y github:whatworksdev/cli init
```

Run the same command again to update; matching notes and connections stay unchanged.

Options: `--client codex|claude-code`, `--project`, `--dry-run`,
`--origin https://your-server.example` (HTTP is allowed only on loopback).

## Changes

- Codex: uses its own `mcp get` / `mcp add` commands to configure
  `https://whatworks.dev/mcp/login` in Codex's configuration; writes a marked note to
  `$CODEX_HOME/AGENTS.md`, default `~/.codex/AGENTS.md`.
- Claude Code: prefers `whatworks@whatworks` from the `whatworksdev/plugins`
  marketplace, installed at user scope. If unavailable, configures user-scope HTTP
  MCP with Claude Code's own CLI. A custom origin always uses MCP because the
  plugin has a fixed endpoint. Writes a marked note to
  `$CLAUDE_CONFIG_DIR/rules/whatworks.md`, default `~/.claude/rules/whatworks.md`.
- `--project` writes notes to `AGENTS.md` / `CLAUDE.md` in the current directory;
  connections and the plugin still use user scope. These files may be shared with
  teammates. Existing bytes outside a single WhatWorks block are preserved.
  Malformed markers or nonregular targets stop that client's setup.
- `--dry-run` prints conditional connection plans and exact notes without invoking
  client commands (even metadata queries can write client bookkeeping).
  One client's failure does not stop the other; any failure gives a nonzero exit.

Restart your client to load the note. Init does not start a model session. Codex
may initiate browser sign-in during MCP setup. For the Claude Code plugin, run
`/whatworks:login` in Claude Code; for MCP fallback, run
`claude mcp login whatworks` interactively.

## Undo

Remove the `<!-- whatworks -->` through `<!-- /whatworks -->` block from the named
note file (or delete a file containing only that block). Remove the connection
with `codex mcp remove whatworks` or
`claude mcp remove whatworks --scope user`. For the plugin, run
`claude plugin uninstall whatworks@whatworks --scope user`; remove the marketplace
only if unused: `claude plugin marketplace remove whatworks`. Custom loopback and
staging origins use names `whatworks-local` and `whatworks-staging` respectively.
Any marketplace added before a failed plugin install can also be removed this way.

## Privacy

Zero dependencies; only the Node.js standard library. The script makes no network
requests and sends no file contents, file paths, project details or telemetry.
It only invokes the clients' CLI commands with fixed plugin identifiers and the
server URL. Those commands can fetch the public plugin from GitHub and contact
MCP for discovery or sign-in; their own network behavior and authentication apply.
The script does not read tokens or print raw CLI metadata or errors.
