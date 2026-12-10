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

## v0.1.4: External source directory picker

The source mount API already accepted an external read-only game source root,
but its directory picker incorrectly used the project workspace guard. Two new
Host regressions reproduced this failure before implementation. Source picker
requests now carry a source purpose through the original UI and MCP bridge;
project browsing keeps the workspace guard. Source browsing provides drive
shortcuts, full ancestor navigation and a path field with a Go action. Excluded
folders and aliases remain rejected before enumeration, and studio data cannot
be browsed as source. Selecting a source still requires `project.godot`.

The final v0.1.4 suite passes 19/19. Official AppBridge plus real stdio in
headless Edge verifies typing an external fixture path, navigating there,
confirming and mounting it, then selecting a workspace project and preserving
model/UI state sharing. The installed cache independently lists an external
fixture and C/D/F drive shortcuts, rejects that fixture for project browsing,
and retains the excluded-root configuration. Actual Codex `plugin/read` reports
v0.1.4 installed, enabled, and declaring `creation-studio`. No real user source
or old Mod was mounted during these checks; native-window acceptance after
plugin reload remains a user verification step.

## v0.1.5: UI resource cache identity

After v0.1.4 installation, the user's screenshot still showed the old picker.
Running studio processes used v0.1.4, but the UI resource URI had remained
unchanged across releases. OpenAI documents that URI as the template cache key.
The server now publishes a versioned URI and the panel subtitle shows its version.
The open tool also reports its runtime version and resource URI.

The protocol assertion first failed on the unversioned URI. The final suite
passes 19/19; the browser check follows the tool's declared URI and verifies the
visible version before testing external source selection. Fresh readback from
the installed v0.1.5 cache confirms its version, new URI and version marker.
The already-running tool in this chat still returns the previous response
without version fields. A full desktop app exit/reopen is the remaining native
acceptance step; no process was terminated automatically.

## 1.0.21-codex-t1: Private test numbering and folder visibility

Test numbers now use the adopted upstream version plus `-codex-t1`, `-codex-t2`, and so on.
The pinned upstream remains 1.0.21. All 19 Node tests pass with 1.0.21-codex-t1.
Directory lists now retain dot folders, node_modules, data and excluded folder
names; attempts to enter excluded targets or their aliases still fail. These
changes are private debugging checkpoints, with native-window acceptance pending.

## Directory visibility

At the user's request, both picker modes now list all directory names, including
dot-prefixed folders, node_modules, studio data, excluded roots and directory
links. Listing a parent no longer applies each child's access guard. Entering,
mounting and writing still enforce their existing boundaries.

Updated regressions failed with the old filtered listing and pass after the
change. The full suite passes 19/19. The browser check also verifies .agents and
node_modules are visible; it waits for the initial listing before editing the
address, removing a timing race in the test. Readback from the installed 0.1.6
cache lists only the immediate entries of F:\\Items and confirms the previously
hidden dot folders and two excluded Mod names are present. No Mod contents
were entered or enumerated.

## 1.0.21-codex-t2: Upgrade entry and installation candidate

Native desktop logs captured the actual failing sidebar request:
`ui://dsh-mod-studio/v0.1.6/panel.html` returned MCP -32602 after a version
change. The server now retains the original URI and a versioned-resource
template, both returning current HTML under the requested URI. The protocol
regression reproduced that exact error before the change, then verified the
old and current responses are equal. Tools continue to advertise the current
versioned URI.

A separate startup probe found the installed 1.0.21-t1 manifest lacked a
workspace argument. Package tests previously rebuilt the live marketplace's
dist/plugin, allowing that local configuration to be overwritten. Tests now
build a temporary marketplace using --out-dir, assert the real candidate's
manifest is unchanged, and start from the declared arguments without injecting
an extra workspace environment variable. This assertion failed before the fix.

The final t2 suite passes 19/19. Browser verification uses the exact legacy
v0.1.6 URI from the desktop log and completes UI/source/project checks without
page errors. Installed t2 readback confirms the same legacy address returns
current HTML and that workspace and excluded-root settings are present. A
redundant t1 reinstall hit a busy cache; no cache was deleted or process ended.
The t2 install succeeded. Native acceptance is awaiting the user's Retry action.

## 1.0.21-codex-t4: Existing projects outside the workspace

Both picker modes now return drive shortcuts and full ancestor navigation.
Existing project selection validates an actual project root independently of
the workspace boundary, and saved selections restore under the same rule.
Documents may belong to the workspace or selected project; image reads remain
inside the selected project. New-project creation keeps its configured-workspace
rule. Excluded directories and studio-data isolation are unchanged.

BaseLib and RitsuLib workflows now use external fixtures and cover parse, draft,
preview, explicit sync, restoration and edited-file conflicts. Additional tests
cover external documents/images, sibling paths, junction escapes and same-name
documents in an excluded cwd. Independent review found that last discrepancy:
the guard checked a project-relative path while upstream read a cwd-relative
path. It was reproduced, fixed by passing the checked canonical path onward,
and re-reviewed. Canonical fixture identity also fixes Windows casing-dependent
false 409 reports.

The packaged namespace-discovery fallback in upstream 1.0.21 previously used
walkFiles' undefined return value. A narrow generated-vendor transform now uses
its output array, without changing pinned source files. The package regression
first reproduced the slice error and then opened a project without RootNamespace,
deriving its namespace from Entry.cs.

Final ordinary-user regression: 21/21. Independent follow-up review confirms its
Important and Minor findings resolved with no new findings; its own restricted
run could not create four junction fixtures. The headless Edge/AppBridge check
uses the old sidebar URI and selects both an external source and an external
project, verifies drive shortcuts, model/UI identity and settings save. Installed
t4 readback confirms external project browsing, C/D/F roots, dot-folder visibility
and legacy URI compatibility. No actual old Mod was opened. Native picker
confirmation and real-project/game acceptance remain separate.

## 1.0.21-codex-t3: Color icon and game-card design

The installed desktop 26.1201.5006.0 treats local custom SVG icons as
currentColor masks; the same image component uses an image for PNG. A package
regression first failed on the previous SVG composer icon. The manifest and
real stdio server now supply PNG. The regression
verifies the packaged PNG signature and actual MCP icon MIME/data URI.

The new original artwork uses a gold header, green card frame, illustration
above a description panel, and a spire with a paintbrush. It contains no playing
card suit or pip. The editable SVG and rendered 256-square transparent PNG are
both packaged. All 20 Node tests pass. Installed t3 tools and its versioned UI
resource were read back. The user's reopen still displayed the previous icon;
calling the already-loaded tool in this chat returned v0.1.5, establishing that
reopening the entry retained an old MCP connection. Full desktop exit/reopen
and a new visual check are still required; no automatic restart was used.


## Sidebar color: host limitation confirmed after restart

The user fully restarted the desktop and still observed gray. The live tool
returned 1.0.21-codex-t4; that installed cache uses the PNG manifest and server
icon, ruling out the earlier stale-connection explanation. Read-only inspection
of desktop 26.1201.5006.0 found that its sidebar entry component requests the
firstPartyPluginSidebarIconStyleForServer$ selector. Without a registered
getSidebarIconStyle override it returns monochrome, which applies to personal
plugins regardless of PNG format. The general-purpose renderer supports color,
but the sidebar caller overrides it. No personal-plugin setting overriding this
rule was found. The previous expectation that PNG plus restart would fix the
sidebar was incorrect. No host files, settings, caches or processes were changed
during this investigation. Original colored card artwork is retained.

## Owner decision: accept monochrome, reduce icon payload

The owner accepted the gray sidebar and stopped color work. Manifest and server
now share only the 1,928-byte editable SVG; the redundant PNG is removed.
Reused build outputs explicitly remove its stale copy. The updated package
regression first failed on the PNG path, then passed, including cleanup of a
seeded obsolete PNG. All 21 tests pass. Equivalent package builds decreased
from 6,133,966 to 6,112,867 bytes (21,099 bytes saved). The active installation
was not replaced or restarted for this packaging-only cleanup.
