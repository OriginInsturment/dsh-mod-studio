# Creation Studio for Codex

Codex host adapter for dsh-mod-studio. The original studio UI, parser, semantic
generator and Host operations are reused; the DSH package remains unchanged.

Requires Node.js 22+. Run `npm ci`, `npm run build`, then `npm test` here.
The build produces a self-contained local Codex plugin in `dist/plugin`.

Set `STUDIO_WORKSPACE` to the absolute workspace allowed for project creation.
`STUDIO_DATA` defaults to `studio-data` inside that workspace; it does not use
the DSH profile or its selected project. Optional `STUDIO_EXCLUDED_ROOTS` is a
JSON array of paths that must not be opened. Local settings are never published.

Upstream version and source commit are pinned in `upstream.json`. Check upstream
changes with `node update-upstream.mjs --check`; merge and rebuild explicitly.
Do not replace an installed plugin with unverified remote code.

Code retains the repository MIT license. Game artwork, Lucide icons and knowledge
pages retain the distinct terms in the root `NOTICE.md`.
