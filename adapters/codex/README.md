# Creation Studio for Codex

Codex host adapter for dsh-mod-studio. The original studio UI, parser, semantic
generator and Host operations are reused; the DSH package remains unchanged.

Requires Node.js 22+. Run `npm ci`, `npm run build`, then `npm test` here.
The build produces a self-contained local Codex plugin in `dist/plugin`.

Set `STUDIO_WORKSPACE` to the absolute workspace allowed for project creation.
`STUDIO_DATA` defaults to `studio-data` inside that workspace; it does not use
the DSH profile or its selected project. Optional `STUDIO_EXCLUDED_ROOTS` is a
JSON array of paths that must not be opened. Local settings are never published.

For a local install, run `node build.mjs --workspace <absolute-workspace>`,
then `codex plugin marketplace add ./dist` and
`codex plugin add dsh-mod-studio-codex@master-studio-local`.
The generated local manifest binds that workspace; it is ignored by Git.
Reload the plugin or start a new Codex chat if the current chat has not loaded
its tools. Open it from the plugin entry or ask to open the Creation Studio.

`mod_studio` provides read/preview and dry-run operations. Mutating operations
use `mod_studio_write`; import/sync still require explicit `write: true`.
The original UI confirms synchronization before requesting the write.

Upstream version and source commit are pinned in `upstream.json`. Check upstream
changes with `node update-upstream.mjs --check`; merge and rebuild explicitly.
Do not replace an installed plugin with unverified remote code.

After reviewing an upstream update, merge the reported branch explicitly.
Run `node update-upstream.mjs --record origin/main` to pin that merged source,
then rebuild, run tests and reinstall. Recording rejects core files that do
not match the selected Git revision. DSH startup never triggers an automatic
Codex adapter update. Keep contributions on a feature branch and submit a PR.

To update an existing local installation after reviewing changes on your feature
branch, run `npm ci` and `npm test`, then rebuild with the same absolute workspace
and run `codex plugin add dsh-mod-studio-codex@master-studio-local` again. Preserve
any local MCP environment settings, including excluded roots, when rebuilding.
The marketplace registration is needed only once. Reload the plugin or open a
new chat to load the updated tools. A Git push updates the branch and its open
PR; it does not update installed plugin copies.

Code retains the repository MIT license. Game artwork, Lucide icons and knowledge
pages retain the distinct terms in the root `NOTICE.md`.
