#!/usr/bin/env node
/**
 * Creation Studio command line.
 *
 * The CLI is a thin headless caller of the same Host store used by the browser
 * panel and the `mod_studio` agent tool. It never re-implements parsing,
 * generation or sync semantics, so a command and a UI action cannot disagree.
 */

import path from 'node:path'
import process from 'node:process'
import {
  createStore,
  configureSource,
  conceptReferenceMarkdown,
  parseDesignText,
  readDesignDocument,
  previewGeneration,
} from '../index.js'
import { projectDefaults } from '../scaffold.js'

const COMMANDS = {
  status: 'Show the selected project, library, content counts and draft counts.',
  defaults: 'Show detected Godot/game-install defaults for creating a project.',
  new: 'Create a Godot 4.5.1 Mono mod project. Usage: new --parent <dir> --mod-id <Id> [--library base|ritsu|none] [--game-version <ver>]',
  open: 'Open a mod project. Usage: open <project> [--source <game-source>]',
  docs: 'List project design documents.',
  parse: 'Parse a Markdown design document. Usage: parse <file> [--kinds cards,relics] [--json]',
  import: 'Parse and merge a design document. Usage: import <file> --write [--kinds ...] [--sync]',
  preview: 'Preview generated files and diagnostics. Usage: preview [--json] [--content]',
  sync: 'Write generated code/localization. Usage: sync --write',
  localize: 'Fill missing zhs localization keys.',
  drafts: 'Print the current draft document as JSON.',
  concept: 'Show the project concept reference (advisory design philosophy).',
  'concept-import': 'Parse a concept design document (DOCX/Markdown/text). Usage: concept-import <file> [--write] [--title <name>]',
  help: 'Show this help.',
}

function usage() {
  return [
    'StS2 Creation Studio CLI',
    '',
    'Usage: mod-studio <command> [options]',
    '',
    ...Object.entries(COMMANDS).map(([name, text]) => `  ${name.padEnd(10)} ${text}`),
    '',
    'Global options:',
    '  --project <dir>   Open this project before running the command.',
    '  --source <dir>    Mount the read-only game source before opening a project.',
    '  --json            Print a machine-readable JSON result.',
    '',
    'Safety: import writes drafts only with --write; sync writes files only with --write.',
  ].join('\n')
}

function parseArgs(argv) {
  const options = { positional: [], flags: new Set(), values: new Map() }
  const valueOptions = new Set(['project', 'source', 'kinds', 'path', 'parent', 'folder', 'mod-id', 'name', 'author', 'description', 'version', 'namespace', 'game', 'game-version', 'library', 'title', 'dependencies'])
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--') {
      options.positional.push(...argv.slice(index + 1))
      break
    }
    if (argument.startsWith('--')) {
      const name = argument.slice(2)
      if (valueOptions.has(name)) {
        const value = argv[index + 1]
        if (value === undefined || value.startsWith('--')) throw new Error(`Option --${name} needs a value.`)
        options.values.set(name, value)
        index += 1
      } else {
        options.flags.add(name)
      }
      continue
    }
    options.positional.push(argument)
  }
  return options
}

function print(value) {
  process.stdout.write(`${value}\n`)
}

async function main() {
  const argv = process.argv.slice(2)
  if (argv.length === 0 || argv[0] === 'help' || argv[0] === '--help' || argv[0] === '-h') {
    print(usage())
    return 0
  }
  const command = argv[0]
  if (!Object.hasOwn(COMMANDS, command)) throw new Error(`Unknown command: ${command}\n\n${usage()}`)
  const options = parseArgs(argv.slice(1))
  if (options.flags.has('help')) {
    print(COMMANDS[command])
    return 0
  }

  const store = createStore()
  await store.load()
  const source = options.values.get('source')
  if (source) await configureSource(source)
  const project = options.values.get('project')
  if (project) await store.setProject(project)

  const state = store.snapshot()
  const asJson = options.flags.has('json')

  if (command === 'status') {
    const value = {
      project: state.project,
      scan: state.scan,
      drafts: state.drafts,
    }
    if (asJson) print(JSON.stringify(value, null, 2))
    else {
      print(state.project ? `Project: ${state.project.modId || state.project.modName || state.project.root}` : 'No project selected.')
      if (state.project) {
        print(`Root: ${state.project.root}`)
        print(`Library: ${state.project.library || 'none'}`)
        print(`Source: ${state.project.sourceArea || '(not mounted)'}`)
        print(`Code: ${state.scan?.counts?.card || 0} cards · ${state.scan?.counts?.relic || 0} relics · ${state.scan?.counts?.power || 0} powers`)
      }
      print(`Drafts: ${(state.drafts.cards || []).length} cards · ${(state.drafts.relics || []).length} relics · ${(state.drafts.events || []).length} events`)
    }
    return 0
  }

  if (command === 'defaults') {
    const value = await projectDefaults()
    if (asJson) print(JSON.stringify(value, null, 2))
    else {
      print(`Godot: ${value.godotVersion} Mono`)
      print(`Game install: ${value.gameInstall || '(not found)'}`)
      print(`Default parent: ${value.defaultParent}`)
    }
    return 0
  }

  if (command === 'new') {
    const parentDir = options.values.get('parent')
    const modId = options.values.get('mod-id')
    if (!parentDir || !modId) throw new Error('new requires --parent and --mod-id.')
    const result = await store.createProject({
      parentDir,
      folderName: options.values.get('folder'),
      modId,
      name: options.values.get('name'),
      author: options.values.get('author'),
      description: options.values.get('description'),
      version: options.values.get('version'),
      namespace: options.values.get('namespace'),
      gameInstall: options.values.get('game'),
      gameVersion: options.values.get('game-version'),
      library: options.values.get('library'),
      externalDependencies: options.values.get('dependencies')?.split(',').map((id) => id.trim()).filter(Boolean),
      openAfterCreate: true,
    })
    if (asJson) print(JSON.stringify(result, null, 2))
    else print(`Created ${result.modId} at ${result.root} and opened it.`)
    return 0
  }

  if (command === 'open') {
    if (!project && options.positional.length === 0) throw new Error('open needs a project folder.')
    if (!project && options.positional.length > 0) await store.setProject(options.positional[0])
    const value = store.snapshot()
    if (asJson) print(JSON.stringify(value, null, 2))
    else print(`Opened ${value.project.modId || value.project.root} (${value.project.library || 'none'}).`)
    return 0
  }

  if (!state.project) throw new Error('No project is open. Use "open <project> --source <game-source>" first.')

  if (command === 'docs') {
    const docs = state.project.docs || []
    if (asJson) print(JSON.stringify({ docs }, null, 2))
    else print(docs.length ? docs.map((doc) => `${doc.name} · ${Math.round((doc.size || 0) / 1024)} KB · ${doc.path}`).join('\n') : 'No documents found.')
    return 0
  }

  if (command === 'drafts') {
    print(JSON.stringify({ drafts: state.drafts }, null, 2))
    return 0
  }

  if (command === 'concept') {
    const record = await store.conceptSnapshot()
    if (!record) {
      if (asJson) print(JSON.stringify({ concept: null }, null, 2))
      else print('No concept reference is stored for this project.')
      return 0
    }
    const reference = conceptReferenceMarkdown(record.brief)
    if (asJson) print(JSON.stringify({ concept: record, reference }, null, 2))
    else {
      print(reference)
      if (record.stale) print('\nSource document changed; run "concept-import" on it again to update the reference.')
      if (record.sourceMissing) print('\nSource document is missing; the stored reference is unchanged.')
    }
    return 0
  }

  if (command === 'concept-import') {
    const file = options.values.get('path') || options.positional[0]
    if (!file) throw new Error('concept-import needs a concept document path.')
    const parsed = await store.parseConcept({ path: file, title: options.values.get('title') })
    const brief = parsed.brief
    if (!options.flags.has('write')) {
      if (asJson) print(JSON.stringify({ ...parsed, write: false }, null, 2))
      else {
        print(`Concept brief: ${brief.title} · ${brief.philosophy.mode}`)
        print(brief.philosophy.summary)
        for (const pillar of brief.philosophy.pillars) print(`- ${pillar.name}: ${pillar.statement}`)
        print('Dry run: pass --write to store this as the project concept reference.')
      }
      return 0
    }
    const record = await store.saveConcept({ path: file, title: options.values.get('title') }, { brief })
    if (asJson) print(JSON.stringify({ brief, concept: record }, null, 2))
    else print(`Stored concept reference "${record.title}" (revision ${record.revision}); advisory only.`)
    return 0
  }

  if (command === 'parse' || command === 'import') {
    const file = options.values.get('path') || options.positional[0]
    if (!file) throw new Error(`${command} needs a Markdown/text path.`)
    const document = await readDesignDocument(state.project.root, state.drafts, { path: file })
    const kinds = options.values.get('kinds')?.split(',').map((kind) => kind.trim()).filter(Boolean)
    const parsed = parseDesignText(document.text, { path: document.path, kinds })
    if (command === 'parse' || !options.flags.has('write')) {
      if (asJson) print(JSON.stringify({ ...parsed, write: false }, null, 2))
      else {
        print(`Parsed ${parsed.candidates.length} candidate(s) from ${document.name}`)
        print(`Stats: ${Object.entries(parsed.stats).filter(([, count]) => count > 0).map(([kind, count]) => `${kind} ${count}`).join(' · ') || 'none'}`)
        for (const candidate of parsed.candidates) {
          print(`[${candidate.kind}] ${candidate.name} (${candidate.className}) ${Math.round(candidate.confidence * 100)}% · ${candidate.effectSummary.join('；')}`)
          for (const warning of candidate.warnings) print(`  ! ${warning}`)
        }
        if (command === 'import') print('Dry run: pass --write to merge these candidates into drafts.')
      }
      return 0
    }
    const imported = await store.importDesign(parsed.candidates)
    if (options.flags.has('sync')) {
      const report = await store.sync()
      if (asJson) print(JSON.stringify({ parse: parsed, imported, report }, null, 2))
      else print(`Imported ${imported.imported.length} preset(s); sync wrote ${report.written.length}, updated ${report.updated.length}, skipped ${report.conflicts.length}.`)
    } else if (asJson) print(JSON.stringify({ parse: parsed, imported }, null, 2))
    else {
      print(`Imported ${imported.imported.length} preset(s): ${imported.imported.map((entry) => `${entry.kind}/${entry.className}`).join(', ') || 'none'}`)
      if (imported.skipped.length) print(`Skipped: ${imported.skipped.map((entry) => `${entry.name || entry.id}: ${entry.reason}`).join(', ')}`)
      print('Drafts saved. Run "preview" or "sync --write" next.')
    }
    return 0
  }

  if (command === 'preview') {
    const value = previewGeneration(state.project, state.drafts, state.scan, {
      includeContent: options.flags.has('content'),
    })
    if (asJson) print(JSON.stringify(value, null, 2))
    else {
      print(`Generated files: ${value.totalGenerated}`)
      for (const file of value.files) print(`${file.path} (${file.bytes} B)`)
      if (value.skipped.length) print(`Skipped: ${value.skipped.map((entry) => `${entry.path}: ${entry.reason}`).join(', ')}`)
      if (value.diagnostics.length) {
        print('Diagnostics:')
        for (const entry of value.diagnostics) print(`  ${entry.level} ${entry.kind}/${entry.className || '-'}: ${entry.message}`)
      }
      if (!options.flags.has('content')) print('Pass --content to include file bodies.')
    }
    return 0
  }

  if (command === 'sync') {
    if (!options.flags.has('write')) {
      const value = previewGeneration(state.project, state.drafts, state.scan, { includeContent: false })
      if (asJson) print(JSON.stringify({ dryRun: true, preview: value }, null, 2))
      else {
        print('Dry run: no files written. Pass --write to sync.')
        print(`Generated files: ${value.totalGenerated}; skipped: ${value.skipped.length}; diagnostics: ${value.diagnostics.length}`)
      }
      return 0
    }
    const report = await store.sync()
    if (asJson) print(JSON.stringify(report, null, 2))
    else print(`Sync written ${report.written.length}, updated ${report.updated.length}, removed ${report.removed.length}, skipped ${report.conflicts.length}.`)
    return 0
  }

  if (command === 'localize') {
    const result = await store.localize()
    if (asJson) print(JSON.stringify(result, null, 2))
    else print(`Wrote ${result.files.length} localization file(s): ${result.files.join(', ')}`)
    return 0
  }

  print(usage())
  return 0
}

main().then((code) => {
  process.exitCode = code
}).catch((error) => {
  process.stderr.write(`mod-studio: ${error?.message || error}\n`)
  process.exitCode = 1
})
