# Creation Studio for native DSH (1.1.1)

The 1.1.1 Creation Studio for DeepSeek Harness. It runs as a normal DSH plugin —
no Codex process, no MCP AppBridge — and keeps the 1.1.0 panel, preview/write
rules and generation pipeline.

- Package: `dsh-mod-studio@1.1.1`, plugin row `mod-studio`, route `/api/mod-studio`.
- Host: `index.js` (DSH entry), `host.js` (guards from the Codex adapter host),
  `vendor/` (upstream studio engine), `data-root.mjs`.
- Client: `client.js` (sidebar entry + main panel; the panel runs the original
  1.1.0 UI in a same-origin iframe and calls the route).
- Agent tools: `mod_studio` (read/preview, never `write=true`) and
  `mod_studio_write` (open/create/import/sync/localize/ai-result/clear).
- Data lives outside the repo: `DSH_HOME/studio-workspace/.studio` by default,
  configurable with `workspace`, `data`, `excludedRoots`.

## Build

Prerequisites (the native build reuses the Codex adapter sources and its generated
panel bundle):

```sh
cd adapters/codex
npm ci
node build.mjs --out-dir <absolute path>/release110
```

Then:

```sh
node adapters/dsh-native/build-native.mjs [--baseline <codex dist/plugin dir or .tgz>]
```

`--baseline` defaults to `adapters/codex/dist/plugin`. Outputs
`adapters/dsh-native/out/package` and
`adapters/dsh-native/out/dsh-mod-studio-1.1.1.tgz`. The vendor engine's
`resolveHome()` is redirected to `data-root.mjs`, so the plugin never mutates the
host `DSH_HOME`.

## Install

Install the tgz as a local DSH bundle, or install a local directory. The plugin
replaces `dsh-mod-studio@1.0.x`; do not enable both.

## Verification (this release)

Measured in isolated DSH profiles against this artifact, not in the upstream CI:

- 18 host assertions: workspace defaults, read-only source mount, project
  creation, drafts → preview → write → C# readback, project switching,
  out-of-workspace/token/traversal rejection.
- 12 UI assertions: panel, cards/source/settings/verify pages, pending badge,
  cancel-without-write, confirm-write, readback equality, no pending after write.
- Theme: follows DSH light/dark (including live `theme/change`).
- Editor: detection and guarded launch; release version/record; local Git
  commit/tag; online translation with confirmation.
- Real game source mount is read-only (verified `project.godot` unchanged).

Known differences from the Codex build: "hand to AI" places the context in a new
conversation draft instead of sending it; no automatic remote push or formal
publish. Game compilation was exercised with a real `dotnet build`, including
error parsing.

