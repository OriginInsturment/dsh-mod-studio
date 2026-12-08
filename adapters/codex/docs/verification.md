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
