# Codex adapter verification

Verified on 2026-12-09 against upstream 1.0.21, commit
`13d4a75ae9a61d32c1e19f348e8d4d41146f6c44`.

- Host tests: empty state isolation, model/HTTP store sharing, excluded paths,
  workspace escapes, Windows junctions, malformed state and configuration.
- Real stdio MCP: UI resource, read/write tools, errors and shared status.
- Portable package: copied into an unrelated directory; starts without DSH,
  reads the original UI and bundled knowledge pages.
- BaseLib and RitsuLib: self-authored minimal fixtures cover design parsing,
  dry-run import/sync, draft persistence, generated card previews, explicit
  writes, restore, edited-file conflicts and stale project identifiers.
- Browser UI: official MCP Apps AppBridge connected to the actual stdio server,
  checked original source setup, workspace picker, loaded project/model shared
  state, project settings, new-project dialog and
  wide/narrow rendering in Edge. Screenshots remain local and are not published.

Run `npm test`; for browser verification set `PLAYWRIGHT_MODULE` to an existing
Playwright `index.mjs`, then run `node verify-ui.mjs` after building.

Native Codex installation is separate from the browser test host. The local
installation was confirmed enabled, but the actual native panel has not yet
been accepted: the user's active window input interrupted UI verification.
No game build, Godot export, game load or combat behavior is claimed.

All fixtures are created from scratch; no existing user Mod is imported.

The final independent review found three Important issues. Regression tests
first reproduced each: missing/stale project identity on settings, synchronization
conflicts not marked as MCP errors, and file paths redirecting scans to a parent.
All three were fixed; the complete Node suite passes 17/17. No minor findings
were deferred. Native panel and game/runtime acceptance remain separate.

## v0.1.2: Codex plugin loader regression

The real Codex `plugin/read` API rejected the v0.1.1 portable `mcp.json`
with `missing field \`$schema\`` and returned `mcpServers: []`. Plugin metadata
and default prompt buttons were still visible, so installation and a direct
stdio launch did not establish host loading or a working sidebar entrypoint.

The build now emits the required Agent Plugins v1 MCP schema. The package
test first failed on the missing schema, then passed after the fix. It also
launches the declared MCP arguments and working directory instead of bypassing
the manifest. The full suite passes 17/17 outside the restricted Windows sandbox;
inside that sandbox two junction fixtures fail with EPERM and the protocol
conflict test cannot obtain its expected report. The normal-user rerun passes
all three without changes to their implementation or assertions.

The actual Codex `plugin/read` API now returns
`mcpServers: ["creation-studio"]` with no plugin MCP parse warning. Local
installation reports v0.1.2 enabled. Readback from its installed cache confirms
five tools, both global and thread entrypoints, an empty-argument open response
with `ready: true`, and no selected project. The existing excluded-root settings
were preserved. Desktop rendering and sidebar opening after plugin reload still
require native acceptance; these checks do not claim that the native UI opened.

## v0.1.3: name, icon and installed-package readback

The adapter now uses the display name 杀戮尖塔2创作台, a bundled SVG card icon,
and shared name/version metadata for the MCP server and UI. The full Node suite
passes 17/17. The real Codex `plugin/read` response reports v0.1.3 installed and
enabled with `creation-studio` registered. A fresh stdio read from that cache
returns all five tools and the 2,251,294-character UI resource, with no project
selected. The cached server, panel, plugin manifest and SVG hashes match this
build. A redundant reinstall encountered a busy cache; the matching installed
copy was verified without deleting or replacing it. Native rendering remains
pending.

## v0.1.3: Display name and card icon

Display names now use `杀戮尖塔2创作台` in the manifest, entrypoint, client
and document title. A shared SVG supplies the plugin logo, composer icon and
MCP server icon used by entrypoint navigation. The technical plugin ID is stable.
The full suite passes 17/17. Readback from the installed v0.1.3 cache confirms
the new name, packaged icon file, serverInfo icon, global entrypoint and absence
of the previous Chinese display name in the bundled panel. The user independently
completed sidebar pinning. The desktop needs to reload the updated plugin before
its existing navigation can reflect the new branding.
