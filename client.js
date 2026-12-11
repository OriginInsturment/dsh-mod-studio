/**
 * Mod Studio — browser half.
 *
 * A single creator workspace for a Slay the Spire 2 mod project. Everything is
 * a draft until the explicit Sync action writes generated C# and localization.
 */
window.__ModuleLoader__.load({
  id: 'dsh-mod-studio',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } = React

    const NS = 'modStudio'
    const PANEL_ID = 'mod-studio'
    const API = 'api/mod-studio'

    const en = {
      'panel.label': 'StS2 Creation Studio',
      'title': 'StS2 Creation Studio',
      'subtitle': 'Slay the Spire 2 mod workspace',
      'noProject.title': 'Choose your mod project',
      'noProject.body': 'Pick the folder that contains project.godot and the .csproj. Drafts stay in DSH; generated code is written only when you press Sync.',
      'project.choose': 'Choose project folder',
      'project.path': 'Enter path',
      'project.pathPlaceholder': 'Absolute folder path, e.g. D:\\Projects\\MyMod',
      'project.save': 'Open',
      'project.refresh': 'Rescan',
      'project.remove': 'Remove current project',
      'project.removeTitle': 'Remove current project?',
      'project.removeBody': 'This only detaches the project from Creation Studio. Draft files, generated code, and the project folder stay untouched. You can then choose another project or create a new one.',
      'project.removeConfirm': 'Remove project',
      'project.new': 'New Godot project',
      'project.newTitle': 'New Godot 4.5.1 Mono project',
      'project.newIntro': 'Create a fresh Slay the Spire 2 mod project. Existing folders are never overwritten.',
      'project.name': 'Display name',
      'project.modId': 'Mod ID',
      'project.namespace': 'Root namespace',
      'project.folder': 'Folder name',
      'project.author': 'Author',
      'project.authorPlaceholder': 'Your name',
      'project.version': 'Version',
      'project.parentDir': 'Parent folder',
      'project.chooseParent': 'Choose',
      'project.gameInstall': 'Slay the Spire 2 install folder',
      'project.library': 'Base library',
      'project.libraryBase': 'BaseLib',
      'project.libraryRitsu': 'RitsuLib',
      'project.libraryNone': 'None (vanilla)',
      'project.gameVersion': 'Target game version',
      'project.versionStable': 'Stable',
      'project.versionBeta': 'Beta',
      'project.versionPast': 'Past version',
      'project.versionInstalled': 'installed',
      'project.versionHintRitsu': 'Versions come from RitsuLib compat directories; pick the game API your mod targets.',
      'project.versionHintBase': 'BaseLib projects are locked to the current beta version.',
      'project.versionHintNone': 'Vanilla projects do not pin a framework compatibility target.',
      'project.dependencies': 'Extra dependency ids',
      'project.dependenciesHint': 'Comma separated. These ids are written to the mod manifest dependencies; the base library is added automatically.',
      'project.description': 'Description',
      'project.descriptionPlaceholder': 'A short mod description',
      'project.createSolution': 'Create .sln',
      'project.createGitIgnore': 'Create .gitignore',
      'project.newHint': 'Creates project.godot, a Godot.NET.Sdk/4.5.1 C# project, a mod manifest, an entry class, folders and an icon. The project is opened in Creation Studio afterwards.',
      'project.target': 'Target folder',
      'project.creating': 'Creating…',
      'project.create': 'Create and open',
      'project.created': 'Created project',
      'project.createdNotOpened': 'Project created but not opened',
      'project.root': 'Root',
      'sync.button': 'Sync to code',
      'sync.dirty': 'Draft changes not saved',
      'sync.saved': 'Drafts saved',
      'sync.saving': 'Saving…',
      'sync.confirmTitle': 'Write generated code?',
      'sync.confirmBody': 'This writes the configured C# skeletons and localization into the mod project. Files you edited are skipped.',
      'sync.confirm': 'Write now',
      'sync.cancel': 'Cancel',
      'sync.running': 'Syncing…',
      'sync.report': 'Last sync',
      'sync.written': 'written',
      'sync.updated': 'updated',
      'sync.removed': 'removed',
      'sync.conflicts': 'skipped',
      'sync.none': 'No files were written.',
      'quick.title': 'Quick actions',
      'quick.localize': 'Fill localization',
      'quick.translate': 'Translate zhs → en',
      'quick.translating': 'Translating localization… this may take a minute',
      'quick.translateDone': '{translated} translated, {skipped} skipped, {failed} failed',
      'quick.enum': 'Create enum',
      'quick.done': 'Done',
      'enum.name': 'Enum class name',
      'enum.fields': 'Fields and values',
      'enum.fieldName': 'Field name',
      'enum.fieldValue': 'Value (optional)',
      'enum.addField': 'Add field',
      'enum.hint': 'Explicit values are optional. Only integers and hex literals are accepted; otherwise the field is auto-numbered.',
      'enum.needField': 'Add at least one enum field.',
      'quick.docs': 'Project docs',
      'quick.docEmpty': 'No .md/.txt docs found.',
      'tab.overview': 'Overview',
      'tab.source': 'Source area',
      'source.title': 'Game source area',
      'source.hint': 'Mount the original game project read-only. Browsing and searching here never modifies it.',
      'source.requiredTitle': 'Choose the source area first',
      'source.requiredBody': 'Before creating or opening a mod project, mount the original game source folder (the folder containing project.godot). It is read-only reference data.',
      'source.requiredHint': 'Nothing is copied or modified; the source project stays where it is.',
      'source.choose': 'Choose source folder',
      'source.change': 'Change folder',
      'source.path': 'Folder path',
      'source.pathPlaceholder': 'Absolute path, e.g. E:\\Slay the Spire 2',
      'source.save': 'Mount',
      'source.clear': 'Clear source',
      'source.refresh': 'Refresh source',
      'source.configured': 'Mounted',
      'source.notConfigured': 'Not mounted',
      'source.project': 'Godot project',
      'source.noProject': 'project.godot not found',
      'source.browse': 'Source files',
      'source.root': 'Source root',
      'source.back': 'Back',
      'source.loading': 'Loading…',
      'source.empty': 'This folder is empty.',
      'source.error': 'Could not load the source area.',
      'source.searchPlaceholder': 'Search classes, signals, resources…',
      'source.search': 'Search',
      'source.searching': 'Searching…',
      'source.searchEmpty': 'No matches.',
      'source.matches': 'matches',
      'source.files': 'files scanned',
      'source.lines': 'lines',
      'source.binary': 'Binary file — preview is unavailable.',
      'source.truncated': 'The file is larger than 2 MB; only the beginning is shown.',
      'source.loadMore': 'Load more lines',
      'directory.title': 'Choose folder',
      'directory.select': 'Select this folder',
      'directory.truncated': 'Too many folders; only the beginning is shown. Enter a path to navigate directly.',
      'source.pickUnavailable': 'Folder picker is unavailable; enter an absolute path.',
      'source.chooseHint': 'The mod project picker unlocks after the source area is mounted.',
      'tab.design': 'Design',
      'tab.character': 'Character',
      'tab.cards': 'Cards',
      'tab.tips': 'Hover tip library',
      'tab.powers': 'Powers',
      'tab.relics': 'Relics',
      'tab.events': 'Events',
      'event.background': 'Event background',
      'event.backgroundMode': 'Background type',
      'event.backgroundImage': 'Background image',
      'event.backgroundScene': 'Background scene',
      'event.layoutScene': 'Layout scene',
      'event.story': 'Event story',
      'event.stages': 'Stages',
      'event.stageTitle': 'Stage label',
      'event.pageId': 'Page id',
      'event.pageDescription': 'Page text',
      'event.options': 'Options',
      'event.optionId': 'Option key',
      'event.optionTitle': 'Option title',
      'event.optionDescription': 'Result text',
      'event.target': 'After choosing',
      'event.end': 'End event',
      'event.addStage': 'Add stage',
      'event.addOption': 'Add option',
      'event.endHint': 'End stage: no options. Choosing this page calls SetEventFinished.',
      'event.stageBackground': 'Stage background override',
      'event.backgroundHint': 'Only the initial image is sent to EventAssetProfile; use a background scene or custom layout to swap images between stages.',
      'event.targetHint': 'Choose an end stage to call SetEventFinished, or a normal page to call SetEventState for the next stage.',
      'event.localizationHint': 'Generated keys: {event}.pages.INITIAL.description, .pages.{page}.description, .options.{option} (Ritsu), and .options.{option}.title/.description (BaseLib).',
      'tab.potions': 'Potions',
      'tab.enchantments': 'Enchantments',
      'tab.code': 'Code map',
      'tab.knowledge': 'Knowledge',
      'tab.more': 'More',
      'tab.console': 'Console',
      'console.hint': 'Actions performed by Creation Studio and whether they succeeded.',
      'console.empty': 'No console entries yet.',
      'console.clear': 'Clear console',
      'console.all': 'All entries',
      'console.success': 'Success',
      'console.error': 'Error',
      'console.ok': 'Completed',
      'console.failed': 'Failed',
      'console.compileOk': 'Build clean in {seconds}s · {warnings} warning(s)',
      'console.compileFail': 'Build failed · {errors} error(s), {warnings} warning(s)',
      'console.deleteCharacter': 'Deleted {character}: {pools} pool(s), {cards} card(s), {relics} relic(s), {potions} potion(s)',
      'console.poolCreated': 'Pool {name} created at {file}',
      'console.poolDeleted': 'Pool {name} removed ({file})',
      'console.removed': 'Removed',
      'console.stillReferenced': 'Still referenced by hand-written files (left untouched):',
      'console.prompt': 'mod-studio',
      'batch.title': 'Batch edit',
      'batch.selectAll': 'Select all',
      'batch.applied': 'Moved {count} item(s) to {pool}',
      'batch.deleted': 'Deleted {count} preset(s)',
      'pool.vanillaForbidden': 'Base-game pools cannot be deleted',
      'pool.default': 'Character / default pool',
      'console.localizeResult': 'Filled {count} localization file(s)',
      'console.translateResult': '{translated} translated · {skipped} skipped · {failed} failed',
      'console.syncResult': '{written} written · {updated} updated · {removed} removed · {conflicts} conflicts',
      'console.settingsResult': 'Base library: {library} · {count} external dependency(ies)',
      'console.projectResult': 'Opened project {id}',
      'console.scanResult': 'Scanned {files} file(s)',
      'console.enumResult': 'Created {file}',
      'console.docResult': 'Read {path}',
      'console.parseResult': 'Parsed {count} preset candidate(s)',
      'console.importResult': 'Imported {count} preset(s), skipped {skipped}',
      'console.previewResult': 'Previewed {count} generated file(s), {diagnostics} diagnostic(s)',
      'console.action.set-project': 'Open project',
      'console.action.clear-project': 'Remove project',
      'console.action.scan': 'Rescan project',
      'console.action.sync': 'Sync code',
      'console.action.localize': 'Fill localization',
      'console.action.translate-localization': 'Translate localization',
      'console.action.create-enum': 'Create enum',
      'console.action.project-settings': 'Project settings',
      'console.action.read-doc': 'Read document',
      'console.action.parse-design': 'Parse design document',
      'console.action.import-presets': 'Import design presets',
      'console.action.preview-generation': 'Preview generation',
      'console.action.create-project': 'Create Godot project',
      'console.action.project-defaults': 'Detect project defaults',
      'nav.workspace': 'Workspace',
      'nav.content': 'Content',
      'nav.reference': 'Reference',
      'nav.more': 'More',
      'overview.mod': 'Mod manifest',
      'overview.id': 'Mod id',
      'overview.namespace': 'Namespace',
      'overview.csproj': 'C# project',
      'overview.godot': 'Godot project',
      'overview.dependencies': 'Dependencies',
      'overview.library': 'Base library',
      'overview.libraryNone': 'None (vanilla)',
      'overview.libraryBase': 'BaseLib',
      'overview.libraryRitsu': 'RitsuLib',
      'overview.libraryAuto': 'Detected automatically',
      'overview.libraryManual': 'Manually selected',
      'overview.detected': 'Detected',
      'overview.externalDependencies': 'External libraries',
      'overview.externalHint': 'Added to the mod manifest as dependencies. The studio does not generate code for them.',
      'overview.dependencyPlaceholder': 'Library id, e.g. MyCoolLib',
      'overview.addDependency': 'Add dependency',
      'overview.saveSettings': 'Save project settings',
      'overview.vanillaHint': 'Vanilla mode: code sync is manual. The studio still writes localization drafts with class-name keys.',
      'overview.frameworkMissing': 'The selected base library is not listed in the manifest dependencies yet.',
      'overview.invalidDependency': 'Invalid dependency id.',
      'overview.settingsSaved': 'Project settings saved.',
      'designGen.button': 'Generate from design',
      'designGen.title': 'Generate preset from a design document',
      'designGen.hint': 'Parses a concrete design (one character, card, relic...) into a ready-to-generate preset.',
      'designGen.parse': 'Parse design',
      'designGen.parsing': 'Parsing...',
      'designGen.needsParse': 'Choose a document, then parse it to review the candidates.',
      'designGen.noDocs': 'This project has no design document yet; add one on the design page first.',
      'designGen.noCandidates': 'No candidate of this kind was found in the document.',
      'designGen.missingTitle': 'Not enough information',
      'designGen.missingHint': 'Add these terms to the design, then parse again:',
      'designGen.duplicateTitle': 'Name already taken',
      'designGen.duplicateRule': 'Will be generated as {name} (appends 1, 2, 3... to avoid the collision).',
      'designGen.acceptRename': 'Use the suggested name',
      'designGen.generate': 'Generate selected ({count})',
      'designGen.imported': 'Imported {count} preset(s)',
      'designGen.ready': 'Ready',
      'overview.manifestSynced': 'Dependency list written to the mod manifest.',
      'overview.rewriteManifest': 'Rewrite manifest',
      'overview.autoWriteHint': 'Choosing a framework or editing dependencies writes <mod>.json right away; no separate save needed.',
      'overview.cardBase': 'Card base class',
      'overview.pools': 'Pools',
      'overview.localization': 'Localization files',
      'overview.docs': 'Project documents',
      'overview.entry': 'Mod entry',
      'overview.entryFound': '[ModInitializer] entry found',
      'overview.entryMissing': 'No [ModInitializer] entry detected',
      'overview.drafts': 'Drafts',
      'overview.scan': 'Code classes',
      'overview.compile': 'Compile test',
      'overview.compileHint': 'Builds the whole project with dotnet to surface code errors; results are written to the console.',
      'overview.compileRunning': 'Compiling…',
      'overview.compileOk': 'Compile test passed',
      'overview.compileFail': 'Compile test found errors — see the console',
      'pool.subtab': 'Pools',
      'pool.hint': 'Base-game pools come from the mounted source area and cannot be deleted. Studio pools live in Scripts/Pools/.',
      'pool.empty': 'No pools of this kind yet.',
      'pool.create': 'New pool',
      'pool.createHint': 'Class name only, for example HeroCardPool',
      'pool.delete': 'Delete pool',
      'pool.vanilla': 'Base game',
      'pool.mod': 'Mod pool',
      'pool.used': '{count} in use',
      'pool.inUse': 'Still referenced by presets — move them first',
      'batch.selected': '{count} selected',
      'batch.moveTo': 'Move to pool',
      'batch.removeFromPool': 'Remove from pool',
      'batch.delete': 'Delete selected',
      'batch.clear': 'Clear selection',
      'batch.deleteConfirm': 'Delete {count} preset(s)? Generated files and localization entries owned by the studio are removed on the next sync.',
      'overview.keyStructures': 'Managers / singletons / event managers',
      'overview.lastSync': 'Last sync',
      'overview.noLastSync': 'Not synced yet',
      'overview.heroKicker': 'Slay the Spire 2 creator workspace',
      'overview.heroBody': 'Scan the project, grow the library, preview cards and relics, and write code only when you are ready.',
      'overview.cardStats': 'Content library',
      'overview.implemented': 'In code',
      'overview.drafts': 'Presets',
      'overview.synced': 'Synced',
      'overview.unsynced': 'Not synced',
      'overview.quickHint': 'These actions write directly into the project. Sync stays the only bulk code path.',
      'overview.library': 'Base library',
      'overview.frames': 'Card frames',
      'overview.framesSource': 'Bundled in plugin',
      'overview.framesBundled': 'Bundled in plugin',
      'collection.add': 'New',
      'collection.empty': 'No entries yet.',
      'collection.selectHint': 'Select a row to inspect it.',
      'collection.delete': 'Delete',
      'collection.duplicate': 'Duplicate',
      'collection.presets': 'Presets',
      'collection.enabled': 'Enabled',
      'collection.disabled': 'Disabled',
      'collection.noItems': 'Create a preset first.',
      'character.title': 'Character',
      'character.desc': 'A mod usually defines one character. The preset also creates or links its card pool.',
      'character.empty': 'No character preset yet.',
      'character.create': 'Create character preset',
      'character.defaultsHint': 'Creating a character also adds one standard Strike and one standard Defend to its card pool, with 4 starting copies of each.',
      'character.savePreset': 'Save preset',
      'character.saved': 'Preset saved.',
      'character.savedList': 'Saved character presets',
      'character.savedNone': 'No saved character presets yet. Fill in the form and press Save preset.',
      'character.loadPreset': 'Load',
      'character.unsaved': 'Unsaved',
      'character.detect': 'Rescan project',
      'character.detectHint': 'Rescan the project to pick up generated or manually added character classes.',
      'character.deletePreset': 'Delete saved preset',
      'preset.generate': 'Generate',
      'preset.generating': 'Generating…',
      'preset.generated': 'Generated {count} file(s).',
      'preset.generateHint': 'Generate code and localization for this preset.',
      'character.delete': 'Delete character',
      'character.deleteWarn': 'Deleting a character can change the whole project in ways you cannot undo.',
      'character.deleteScope': 'Only that character class and the classes that belong to it are removed: its card pool, relic pool and potion pool, plus every card, relic and potion registered in those pools. Your project, its other classes and hand-written files stay; presets of the deleted character are dropped from the preset list.',
      'character.deleteConfirm': 'Delete permanently',
      'character.deleteDone': 'Character deleted',
      'character.deleteReferences': 'Still referenced by hand-written files (left untouched)',
      'character.deleteKept': 'Hand-written class files were kept (delete them yourself if needed)',
      'character.deleteBackup': 'Deleted files were backed up to',
      'character.project': 'Project character',
      'character.projectHint': 'Read from the C# class and localization in this project.',
      'character.fromProject': 'Create preset from this character',
      'character.applyProject': 'Copy project values',
      'character.preset': 'Studio preset',
      'character.noProject': 'No character class detected in this project.',
      'character.status': 'Sync state',
      'character.pools': 'Pools',
      'character.expand': 'Show details',
      'character.collapse': 'Hide details',
      'character.details': 'Character details',
      'character.startingCards': 'Starting cards',
      'character.startingRelics': 'Starting relics',
      'character.none': 'None detected',
      'field.className': 'Class name',
      'field.title': 'Name',
      'field.description': 'Description',
      'field.cost': 'Cost',
      'field.type': 'Type',
      'field.rarity': 'Rarity',
      'field.target': 'Target',
      'target.anyEnemy': 'Any enemy',
      'target.allEnemies': 'All enemies',
      'target.randomEnemy': 'Random enemy',
      'target.anyAlly': 'Any non-self ally',
      'target.allAllies': 'All allies',
      'target.anyPlayer': 'Any player',
      'target.self': 'Self',
      'target.none': 'No target',
      'target.targetedNoCreature': 'Targeted, no creature',
      'target.osty': 'Osty',
      'card.targetHint': 'The target controls damage and default status targets; each status effect can override it below.',
      'field.pool': 'Pool class',
      'field.damage': 'Damage',
      'field.block': 'Block',
      'field.upgradeDamage': 'Upgrade +damage',
      'field.starter': 'Starter card/relic',
      'field.starterCount': 'Starting copies',
      'field.shop': 'Can appear in shops',
      'field.enabled': 'Generate code',
      'field.flavor': 'Flavor text',
      'field.cards': 'Cards (draw)',
      'field.usage': 'Usage',
      'field.act': 'Act',
      'field.extraText': 'Extra card text',
      'field.maxHp': 'Starting HP',
      'field.startingGold': 'Starting gold',
      'field.gender': 'Gender',
      'field.color': 'Color (hex)',
      'field.cardPool': 'Card pool',
      'field.relicPool': 'Relic pool',
      'field.potionPool': 'Potion pool',
      'field.hits': 'Hit count',
      'field.hasAttack': 'Has attack',
      'field.hasBlock': 'Has block',
      'field.upgradeBlock': 'Upgrade +block',
      'field.effect': 'Effect',
      'field.effectValue': 'Effect value',
      'field.upgradeEffect': 'Upgrade +effect',
      'field.portrait': 'Card art path',
      'field.frame': 'Card frame path',
      'field.draw': 'Draw cards',
      'field.energy': 'Gain energy',
      'field.upgradeDraw': 'Upgrade +draw',
      'field.upgradeEnergy': 'Upgrade +energy',
      'field.customText': 'Extra description line',
      'field.icon': 'Small icon path',
      'field.iconOutline': 'Outline icon path',
      'field.bigIcon': 'Big icon path',
      'field.powerType': 'Power type',
      'field.stackType': 'Stack type',
      'field.instanceType': 'Instance type',
      'field.effectType': 'Effect type',
      'field.timing': 'Trigger',
      'field.value': 'Value',
      'field.smartDescription': 'Smart description',
      'field.sourcePath': 'Source file',
      'field.docTitle': 'Title',
      'field.docKind': 'Kind',
      'field.docVersion': 'Version',
      'field.docStatus': 'Status',
      'field.docContent': 'Design content (Markdown)',
      'field.docAcceptance': 'Review / acceptance notes',
      'code.search': 'Search class, namespace, file…',
      'code.all': 'All kinds',
      'code.kind.character': 'Character',
      'code.kind.card': 'Card',
      'code.kind.cardBase': 'Card base',
      'code.kind.relic': 'Relic',
      'code.kind.power': 'Power',
      'code.kind.potion': 'Potion',
      'code.kind.event': 'Event',
      'code.kind.enchantment': 'Enchantment',
      'code.kind.pool': 'Card pool',
      'code.kind.relicPool': 'Relic pool',
      'code.kind.potionPool': 'Potion pool',
      'code.kind.manager': 'Manager',
      'code.kind.singleton': 'Singleton',
      'code.kind.eventManager': 'Event manager',
      'code.kind.other': 'Other',
      'code.onlyKey': 'Key structures only (manager / singleton / event manager)',
      'code.detail': 'Class detail',
      'code.empty': 'No matching classes.',
      'code.hint': 'Scanned declarations, singleton/manager classes, and registration attributes.',
      'design.title': 'Design documents',
      'design.desc': 'Store design intent, scope, legality constraints, and acceptance criteria. A later review compares the built mod against these documents.',
      'design.empty': 'No design document yet.',
      'design.create': 'New design doc',
      'design.baseline': 'Baseline from drafts',
      'design.preview': 'Preview',
      'design.edit': 'Edit',
      'design.delete': 'Delete',
      'design.duplicate': 'Duplicate',
      'design.select': 'Select a design document to edit it.',
      'design.updated': 'Updated',
      'design.projectDocs': 'Project documents',
      'design.importHint': 'Absorb Markdown/text files into a design document, or link DOCX/PDF as a reference.',
      'design.absorb': 'Absorb',
      'design.append': 'Append to current',
      'design.reference': 'Link',
      'design.referenceHint': 'DOCX/PDF stays as a source reference; open it outside the studio to read the full text.',
      'design.externalPlaceholder': 'External document path (absolute or ~/...)',
      'design.absorbExternal': 'Absorb external',
      'design.referenceExternal': 'Link external',
      'design.imported': 'Imported into design docs',
      'design.source': 'Source',
      'design.noDocs': 'No project documents found.',
      'design.fromFile': 'from file',
      'design.unsupported': 'This format is linked, not parsed.',
      'design.currentDocMissing': 'Select a design document first.',
      'design.parse': 'Parse into presets',
      'design.parseResult': 'Design parser',
      'design.parseReview': 'Review candidates before importing; uncertain names and unsupported prose are reported.',
      'design.parseAll': 'Select all',
      'design.parseClear': 'Clear selection',
      'design.parseImport': 'Import {count}',
      'design.parsePreview': 'Preview generation',
      'design.parseClose': 'Close',
      'design.parseEmpty': 'No preset candidates were found. Use the documented headings, key/value lists or a table.',
      'design.parseNoneSelected': 'Select at least one candidate.',
      'design.parseImported': 'Imported {count} preset(s); skipped {skipped}.',
      'design.parseGeneration': 'Generation pipeline',
      'concept.title': 'Concept reference',
      'concept.advisory': 'Reference only, never a requirement. The implementation may diverge, and this concept can change as development continues.',
      'concept.empty': 'No concept reference yet. Pick a concept design document to keep its intent next to this project.',
      'concept.use': 'Use as concept reference',
      'concept.refresh': 'Refresh from source',
      'concept.remove': 'Remove reference',
      'concept.revision': 'Revision {n}',
      'concept.stale': 'Source changed; refresh to update',
      'concept.sourceMissing': 'Source file is missing; stored reference unchanged',
      'concept.saved': 'Stored concept reference (revision {n}).',
      'concept.removed': 'Concept reference removed.',
      'concept.philosophy': 'Design philosophy',
      'concept.derived': 'derived from structure',
      'concept.stated': 'stated in the document',
      'concept.pillars': 'Pillars',
      'concept.coreLoop': 'Core loop',
      'concept.resources': 'Resources',
      'concept.principles': 'Principles',
      'concept.nonGoals': 'Non-goals',
      'concept.open': 'Open directions',
      'concept.source': 'Source',
      'concept.previewOnly': 'This only reads and summarizes the document; nothing is written to the mod project.',
      'concept.externalHint': 'A DOCX or Markdown concept document can be linked from anywhere on this machine.',
      'design.kind.character': 'Character', 'design.kind.cards': 'Cards', 'design.kind.relics': 'Relics',
      'design.kind.powers': 'Powers', 'design.kind.potions': 'Potions', 'design.kind.events': 'Events',
      'design.kind.enchantments': 'Enchantments',
      'semantic.title': 'Semantic effects',
      'semantic.hint': 'Advanced effects not covered by the structured fields. They are lowered into C# on Sync.',
      'semantic.placeholder': 'heal 5\nmaxhp 3\ngold 20\npower 2 Vulnerable x1 AllEnemies',
      'semantic.format': 'One effect per line: action amount [power] [xN] [target]. Supported: damage, block, draw, energy, stars, power, heal, maxhp, gold, losehp, forge, summon.',
      'semantic.none': 'No advanced effects.',
      'sync.diagnostics': 'Generation diagnostics',
      'card.globalFrame': 'Global card frame',
      'card.implemented': 'In code',
      'card.notImplemented': 'Draft only',
      'card.search': 'Search name, class, or description…',
      'card.rarityAll': 'All rarities',
      'card.poolType': 'Pool type',
      'card.poolAll': 'All pool types',
      'card.poolCharacter': 'Character pool',
      'card.poolColorless': 'Colorless pool',
      'card.poolDerived': 'Derived / token pool',
      'card.poolOther': 'Other custom pool',
      'card.poolUnassigned': 'Unassigned',
      'card.poolClass': 'Pool class',
      'card.typeAll': 'All types',
      'card.art': 'Card art',
      'card.framePreview': 'Frame preview',
      'card.newPreset': 'New card preset',
      'card.presetDesc': 'Compose the effect first; the description is generated from the fields and can still be edited by hand.',
      'card.editPreset': 'Edit preset',
      'card.createDraft': 'Create draft from this card',
      'card.saveToLibrary': 'Add to card library',
      'card.generateDescription': 'Generate from effect',
      'card.manual': 'Manual description',
      'card.auto': 'Auto-generated',
      'card.descriptionHint': 'Generic wording follows the game localization. Use {Damage:diff()} style dynamic variables.',
      'card.customEffect': 'Custom effect note',
      'card.effects': 'Effect',
      'card.powers': 'Apply / gain powers',
      'card.addPower': 'Add power effect',
      'card.powerName': 'Power class',
      'card.powerAmount': 'Base stacks',
      'card.powerUpgrade': 'Upgrade adds',
      'card.powerTarget': 'Apply to',
      'card.powerFollowCard': 'Follow card target',
      'card.powerBase': 'Base',
      'card.powerSummary': 'Base: {base} · Upgraded: {upgraded}',
      'card.powerUpgradeHint': 'The second number is added only after upgrade; turn on “Show upgraded preview” to verify it.',
      'card.powerTargetHint': 'Default follows the card target; choosing a target here overrides it for this status only.',
      'card.previewUpgraded': 'Show upgraded preview',
      'card.previewBase': 'Show base preview',
      'card.powerEnemy': 'Enemy',
      'card.powerSelf': 'Self',
      'card.noPowers': 'No power effect.',
      'card.attackSection': 'Attack',
      'card.blockSection': 'Block',
      'card.resourceSection': 'Draw & energy',
      'card.artSection': 'Art & frame',
      'card.defaultArt': 'Default art',
      'card.localization': 'Localization key',
      'card.sourceCode': 'Source',
      'card.preview': 'Live preview',
      'card.invalidClass': 'Class name must be a valid C# identifier.',
      'card.duplicateSuffix': 'Copy',
      'card.imported': 'Draft created. Rename the class if you also want to generate a new card.',
      'card.projectOnly': 'Defined in code',
      'card.draftOnly': 'Preset not synced',
      'card.count': '{count} cards',
      'card.presetTitle': 'Card preset',
      'card.detail': 'Card detail',
      'card.upgradeBefore': 'Base',
      'card.upgradeAfter': 'Upgraded',
      'card.libraryUpgrade': 'Library',
      'card.detailUpgrade': 'Detail',
      'card.view': 'Card size',
      'card.viewSmall': 'Small icons',
      'card.viewMedium': 'Large icons',
      'card.viewLarge': 'Extra large',
      'card.viewList': 'Details list',
      'card.listHint': 'Name, cost, type and description in one row',
      'card.keywordLibrary': 'Keywords & variables',
      'card.keywordLibHint': 'Every keyword and dynamic variable that appears on cards, collected from the game and mod localization.',
      'card.keywords': 'Card keywords',
      'card.addKeyword': 'Add keyword',
      'card.newKeyword': 'New keyword preset',
      'card.editKeyword': 'Edit keyword',
      'card.noKeywords': 'No keyword selected.',
      'card.keywordHint': 'Prefix keywords are rendered above the effect, suffix keywords below it; both groups are sorted alphabetically.',
      'card.upgradeAdded': 'Added on upgrade',
      'card.upgradeRemoved': 'Removed on upgrade',
      'card.dynamicVars': 'Dynamic variables',
      'card.hoverTips': 'Hover tips (ExtraHoverTips)',
      'card.hoverTipsHint': 'Selected static tips are emitted as HoverTipFactory calls in generated code.',
      'card.newTip': 'New hover-tip preset',
      'card.editTip': 'Edit hover tip',
      'card.tipKey': 'Localization key',
      'card.tipLabel': 'Title',
      'card.tipDescription': 'Description',
      'card.tipHint': 'Custom tips are written to static_hover_tips.json and generated as HoverTipFactory.Static(ModHoverTips.X) entries.',
      'card.noTips': 'No hover tip selected.',
      'card.addDynamicVar': 'Add dynamic variable',
      'card.newVariable': 'New dynamic variable preset',
      'card.editVariable': 'Edit dynamic variable',
      'card.noVariables': 'No extra dynamic variable.',
      'card.varHint': 'Values become {Key:diff()} placeholders in card text and are upgraded through DynamicVars[Key].',
      'card.varClass': 'Variable class',
      'card.varKey': 'Variable key',
      'card.varValue': 'Base value',
      'card.varUpgrade': 'Upgrade +',
      'card.varDescription': 'Tooltip description',
      'card.searchKeywords': 'Search keywords…',
      'card.searchVariables': 'Search variables and tips…',
      'card.keywordCount': '{count} keywords',
      'card.variableCount': '{count} variables',
      'card.prefixKeywords': 'Prefix line',
      'card.suffixKeywords': 'Suffix line',
      'card.diffUp': 'Changed by upgrade (after)',
      'card.diffDown': 'Changed by upgrade (before)',
      'card.origin': 'Origin',
      'card.originGame': 'Base game',
      'card.originMod': 'Mod',
      'card.originCustom': 'Studio preset',
      'card.keywordCode': 'Code reference',
      'card.keywordLocKey': 'Localization key',
      'card.keywordPosition': 'Render position',
      'card.positionBefore': 'Before description',
      'card.positionAfter': 'After description',
      'card.keywordHolder': 'Holder class',
      'card.keywordField': 'Field name',
      'card.keywordKey': 'Custom enum name',
      'card.keywordLabel': 'Display name',
      'card.keywordDescription': 'Keyword description',
      'card.variableTips': 'Variables & hover tips',
      'card.tipTab': 'Other tips',
      'card.tipCount': 'Tips',
      'card.newKeywordDone': 'Keyword preset saved in the studio.',
      'card.newVariableDone': 'Dynamic variable preset saved in the studio.',
      'card.addPowerInline': 'Create a status directly',
      'card.addPowerInlineHint': 'The new status is added to the status library and selected for this card.',
      'card.modalClose': 'Close',
      'card.keywordSourceHint': 'Base game data comes from the source area localization; mod data merges with it.',
      'card.codeHint': 'Sync writes a C# holder class and its localization entries.',
      'card.listDescription': 'Description',
      'potion.newPreset': 'New potion preset',
      'potion.presetTitle': 'Potion preset',
      'potion.presetDesc': 'Potion fields mirror PotionModel: rarity, usage, target, icons and dynamic values.',
      'potion.usage': 'Usage',
      'potion.target': 'Target',
      'potion.cards': 'Cards drawn',
      'potion.energy': 'Energy gained',
      'potion.heal': 'Heal amount',
      'potion.icon': 'Potion image',
      'potion.outline': 'Outline image',
      'potion.saveToLibrary': 'Add to potion library',
      'potion.editPreset': 'Edit preset',
      'potion.createDraft': 'Create draft from this potion',
      'potion.search': 'Search potions…',
      'potion.count': '{count} potions',
      'potion.detail': 'Potion detail',
      'potion.rarityAll': 'All rarities',
      'potion.preview': 'Potion preview',
      'enchant.newPreset': 'New enchantment preset',
      'enchant.presetTitle': 'Enchantment preset',
      'enchant.presetDesc': 'Enchantments add card text and hooks. Set the icon, amount display and extra text.',
      'enchant.icon': 'Enchantment icon',
      'enchant.showAmount': 'Show amount on card',
      'enchant.extraCardText': 'Extra card text',
      'enchant.saveToLibrary': 'Add to enchantment library',
      'enchant.editPreset': 'Edit preset',
      'enchant.createDraft': 'Create draft from this enchantment',
      'enchant.search': 'Search enchantments…',
      'enchant.count': '{count} enchantments',
      'enchant.detail': 'Enchantment detail',
      'enchant.preview': 'Enchantment preview',
      'common.done': 'Done',
      'relic.newPreset': 'New relic preset',
      'relic.presetDesc': 'The relic fields mirror the base RelicModel surface: rarity, icons, dynamic values, trigger, flavor.',
      'relic.effect': 'Combat effect',
      'relic.value': 'Effect value',
      'relic.timing': 'Trigger',
      'relic.turnStart': 'Start of turn',
      'relic.combatVictory': 'After combat',
      'relic.pickup': 'On pickup',
      'relic.powerName': 'Power class',
      'relic.icon': 'Small icon',
      'relic.iconOutline': 'Outline icon',
      'relic.bigIcon': 'Big icon',
      'relic.saveToLibrary': 'Add to relic library',
      'relic.generateDescription': 'Generate description',
      'relic.fields': 'Relic fields reference',
      'relic.fieldsHint': 'These fields come from RelicModel and the generated template.',
      'relic.flavorHint': 'One short flavor sentence; it is not the mechanical description.',
      'relic.editPreset': 'Edit preset',
      'relic.createDraft': 'Create draft from this relic',
      'relic.search': 'Search relics…',
      'relic.allRarities': 'All rarities',
      'relic.poolType': 'Relic pool type',
      'relic.poolAll': 'All relic pools',
      'relic.poolCharacter': 'Character relic pool',
      'relic.poolShared': 'Shared relic pool',
      'relic.poolEvent': 'Event / ancient relic pool',
      'relic.poolOther': 'Other relic pool',
      'relic.poolUnassigned': 'Unassigned',
      'relic.detail': 'Relic detail',
      'relic.count': '{count} relics',
      'relic.imported': 'Draft created. Rename the class for a new relic.',
      'relic.projectOnly': 'Defined in code',
      'relic.draftOnly': 'Preset not synced',
      'relic.presetTitle': 'Relic preset',
      'power.newPreset': 'New power preset',
      'power.presetDesc': 'Powers are the status icons in combat. Set type, stacking, icons and text.',
      'power.type': 'Power type',
      'power.stack': 'Stack type',
      'power.instance': 'Instance type',
      'power.icon': 'Small icon',
      'power.bigIcon': 'Big icon',
      'power.smartDescription': 'Smart description',
      'power.remoteDescription': 'Remote description',
      'power.saveToLibrary': 'Add to power library',
      'power.editPreset': 'Edit preset',
      'power.createDraft': 'Create draft from this power',
      'power.search': 'Search powers…',
      'power.count': '{count} powers',
      'power.detail': 'Power detail',
      'power.projectOnly': 'Defined in code',
      'power.imported': 'Draft created. Rename the class for a new power.',
      'power.buff': 'Buff',
      'power.debuff': 'Debuff',
      'power.other': 'Neutral',
      'power.presetTitle': 'Power preset',
      'status.synced': 'Synced',
      'status.unsynced': 'Not synced',
      'status.code': 'In code',
      'status.draft': 'Draft',
      'status.syncedTitle': 'Generated by the studio and present in the manifest.',
      'status.unsyncedTitle': 'Preset only; press Sync to write it.',
      'status.codeTitle': 'This class exists in project code but is not owned by the studio.',
      'page.library': 'Library',
      'page.preset': 'Preset',
      'page.count': 'Sorted by rarity and name',
      'page.filtered': 'Current {count}',
      'knowledge.basics': 'Basics',
      'knowledge.ritsulib': 'RitsuLib overview',
      'knowledge.ritsulib-start': 'RitsuLib start',
      'knowledge.ritsulib-content': 'Content types',
      'knowledge.ritsulib-systems': 'Gameplay systems',
      'knowledge.ritsulib-tools': 'Mod tools',
      'knowledge.card-text': 'Card text standard',
      'knowledge.relic-text': 'Relic text & fields',
      'knowledge.description-text': 'Variables & rich descriptions',
      'knowledge.code-generation': 'Code generation rules',
      'knowledge.group.start': 'Start here',
      'knowledge.group.content': 'Content',
      'knowledge.group.systems': 'Gameplay',
      'knowledge.group.tools': 'Tools',
      'knowledge.group.reference': 'Reference',
      'knowledge.loading': 'Loading…',
      'knowledge.error': 'Could not load the knowledge page.',
      'more.title': 'Extension space',
      'more.body': 'Content types a StS2 mod may add later. None of them are generated yet.',
      'more.orbs': 'Orbs',
      'more.ancients': 'Ancients',
      'more.monsters': 'Monsters / encounters',
      'more.timeline': 'Timeline / epochs',
      'more.audio': 'Audio / FMOD',
      'more.planned': 'Planned',
      'common.loading': 'Loading…',
      'common.retry': 'Retry',
      'common.save': 'Save',
      'common.cancel': 'Cancel',
      'common.close': 'Close',
      'common.collapse': 'Collapse',
      'common.expand': 'Expand',
      'common.error': 'Something went wrong',
      'common.select': 'Select an entry to see details.',
      'common.none': 'None',
      'common.more': 'More',
      'common.refresh': 'Refresh',
      'common.open': 'Open',
      'common.copy': 'Copy',
      'common.unsaved': 'Unsaved changes',
    }

    const zh = {
      'panel.label': '杀戮尖塔2创作台',
      'title': '杀戮尖塔2创作台',
      'subtitle': '杀戮尖塔 2 mod 工作区',
      'noProject.title': '选择你的 mod 工程',
      'noProject.body': '选择包含 project.godot 和 .csproj 的文件夹。草稿只保存在 DSH 中，只有按下「同步到代码」时才会写入工程。',
      'project.choose': '选择工程目录',
      'project.path': '输入路径',
      'project.pathPlaceholder': '绝对路径，例如 D:\\Projects\\MyMod',
      'project.save': '打开',
      'project.refresh': '重新扫描',
      'project.remove': '移除当前工程',
      'project.removeTitle': '移除当前工程？',
      'project.removeBody': '只会从创作台中卸载当前工程，不会删除工程目录、草稿或已生成代码。移除后可以切换其他工程或新建工程。',
      'project.removeConfirm': '移除工程',
      'project.new': '新建 Godot 工程',
      'project.newTitle': '新建 Godot 4.5.1 Mono 工程',
      'project.newIntro': '创建一个全新的杀戮尖塔 2 mod 工程；不会覆盖已有文件夹。',
      'project.name': '显示名称',
      'project.modId': 'Mod ID',
      'project.namespace': '根命名空间',
      'project.folder': '文件夹名',
      'project.author': '作者',
      'project.authorPlaceholder': '你的名字',
      'project.version': '版本',
      'project.parentDir': '父目录',
      'project.chooseParent': '选择',
      'project.gameInstall': '杀戮尖塔 2 安装目录',
      'project.library': '基础库',
      'project.libraryBase': 'BaseLib',
      'project.libraryRitsu': 'RitsuLib',
      'project.libraryNone': '无（纯原版）',
      'project.gameVersion': '目标游戏版本',
      'project.versionStable': '正式版',
      'project.versionBeta': '测试版',
      'project.versionPast': '过往版本',
      'project.versionInstalled': '已安装',
      'project.versionHintRitsu': '版本来自 RitsuLib compat 目录，选择你的 mod 要兼容的游戏 API。',
      'project.versionHintBase': 'BaseLib 工程固定使用当前测试版。',
      'project.versionHintNone': '纯原版工程不锁定框架兼容目标。',
      'project.dependencies': '附加依赖库 ID',
      'project.dependenciesHint': '用逗号分隔；这些 ID 会写入 mod 清单的 dependencies。基础库会自动写入。',
      'project.description': '描述',
      'project.descriptionPlaceholder': '简短的 mod 描述',
      'project.createSolution': '创建 .sln',
      'project.createGitIgnore': '创建 .gitignore',
      'project.newHint': '将创建 project.godot、Godot.NET.Sdk/4.5.1 C# 工程、mod 清单、入口类、目录与图标；创建后自动在创作台打开。',
      'project.target': '目标目录',
      'project.creating': '创建中…',
      'project.create': '创建并打开',
      'project.created': '已创建工程',
      'project.createdNotOpened': '工程已创建但未打开',
      'project.root': '根目录',
      'sync.button': '同步到代码',
      'sync.dirty': '草稿有未保存修改',
      'sync.saved': '草稿已保存',
      'sync.saving': '保存中…',
      'sync.confirmTitle': '写入生成代码？',
      'sync.confirmBody': '将把 C# 骨架与本地化写入 mod 工程；你手动改过的文件会跳过。',
      'sync.confirm': '立即写入',
      'sync.cancel': '取消',
      'sync.running': '同步中…',
      'sync.report': '上次同步',
      'sync.written': '新建',
      'sync.updated': '更新',
      'sync.removed': '删除',
      'sync.conflicts': '跳过',
      'sync.none': '没有写入任何文件。',
      'quick.title': '快速操作',
      'quick.localize': '补全本地化',
      'quick.translate': '一键翻译 zhs → en',
      'quick.translating': '正在翻译本地化…可能需要一分钟',
      'quick.translateDone': '已翻译 {translated} 条，跳过 {skipped} 条，失败 {failed} 条',
      'quick.enum': '创建 Enum',
      'quick.done': '完成',
      'enum.name': 'Enum 类名',
      'enum.fields': '字段与值',
      'enum.fieldName': '字段名',
      'enum.fieldValue': '值（可选）',
      'enum.addField': '添加字段',
      'enum.hint': '值可留空自动编号；填写时只接受整数或十六进制字面量。',
      'enum.needField': '至少需要一个枚举字段。',
      'quick.docs': '工程文档',
      'quick.docEmpty': '没有找到 .md/.txt 文档。',
      'tab.overview': '概览',
      'tab.source': '源码区',
      'source.title': '游戏源码区',
      'source.hint': '以只读方式挂载原游戏工程；在这里浏览和搜索不会修改源码。',
      'source.requiredTitle': '请先指定源码区',
      'source.requiredBody': '新增或指定 mod 工程前，必须先挂载原游戏源码目录（包含 project.godot 的文件夹）。它只作为只读参考资料。',
      'source.requiredHint': '不会复制或修改任何文件，源码工程仍留在原位置。',
      'source.choose': '选择源码目录',
      'source.change': '更换目录',
      'source.path': '目录路径',
      'source.pathPlaceholder': '绝对路径，例如 E:\\Slay the Spire 2',
      'source.save': '挂载',
      'source.clear': '清除源码',
      'source.refresh': '刷新源码',
      'source.configured': '已挂载',
      'source.notConfigured': '未挂载',
      'source.project': 'Godot 工程',
      'source.noProject': '未找到 project.godot',
      'source.browse': '源码文件',
      'source.root': '源码根目录',
      'source.back': '返回上级',
      'source.loading': '加载中…',
      'source.empty': '这个目录是空的。',
      'source.error': '无法加载源码区。',
      'source.searchPlaceholder': '搜索类名、信号、资源…',
      'source.search': '搜索',
      'source.searching': '搜索中…',
      'source.searchEmpty': '没有匹配结果。',
      'source.matches': '条匹配',
      'source.files': '个文件',
      'source.lines': '行',
      'source.binary': '二进制文件，暂不支持预览。',
      'source.truncated': '文件大于 2 MB，只显示开头部分。',
      'source.loadMore': '加载更多行',
      'directory.title': '选择目录',
      'directory.select': '选择当前目录',
      'directory.truncated': '文件夹过多，仅显示开头部分。可输入路径直接跳转。',
      'source.pickUnavailable': '当前环境无法打开目录选择器，请直接输入绝对路径。',
      'source.chooseHint': '挂载源码区后才能选择 mod 工程。',
      'tab.design': '设计文档',
      'tab.character': '角色',
      'tab.cards': '卡牌库',
      'tab.tips': '悬浮提示库',
      'tab.powers': '状态',
      'tab.relics': '遗物库',
      'tab.events': '事件',
      'event.background': '事件背景',
      'event.backgroundMode': '背景类型',
      'event.backgroundImage': '背景图',
      'event.backgroundScene': '背景场景',
      'event.layoutScene': '布局场景',
      'event.story': '事件故事',
      'event.stages': '事件阶段',
      'event.stageTitle': '阶段名称',
      'event.pageId': '页面 ID',
      'event.pageDescription': '本页文本',
      'event.options': '选项',
      'event.optionId': '选项键',
      'event.optionTitle': '选项标题',
      'event.optionDescription': '选项结果文本',
      'event.target': '选择后',
      'event.end': '结束事件',
      'event.addStage': '添加阶段',
      'event.addOption': '添加选项',
      'event.endHint': '结束阶段不需要选项；选择该页面会调用 SetEventFinished 结束事件。',
      'event.stageBackground': '阶段背景覆盖',
      'event.backgroundHint': '只有初始背景图会写入 EventAssetProfile；阶段间切换图片请使用背景场景或自定义布局。',
      'event.targetHint': '选择结束阶段会在选择后调用 SetEventFinished；选择普通页面会调用 SetEventState 进入下一阶段。',
      'event.localizationHint': '生成键：{event}.pages.INITIAL.description、.pages.{page}.description、.options.{option}（Ritsu），以及 .options.{option}.title/.description（BaseLib）。',
      'tab.potions': '药水',
      'tab.enchantments': '附魔',
      'tab.code': '代码结构',
      'tab.knowledge': '知识库',
      'tab.more': '更多',
      'tab.console': '控制台',
      'console.hint': '记录创作台执行过的操作和处理结果。',
      'console.empty': '还没有控制台记录。',
      'console.clear': '清空控制台',
      'console.all': '全部记录',
      'console.success': '成功',
      'console.error': '失败',
      'console.ok': '完成',
      'console.failed': '失败',
      'console.compileOk': '编译通过，用时 {seconds} 秒 · {warnings} 条警告',
      'console.compileFail': '编译失败 · {errors} 个错误，{warnings} 条警告',
      'console.deleteCharacter': '已删除角色 {character}：{pools} 个池、{cards} 张卡牌、{relics} 个遗物、{potions} 瓶药水',
      'console.poolCreated': '已新增池子 {name}（{file}）',
      'console.poolDeleted': '已删除池子 {name}（{file}）',
      'console.removed': '已移除',
      'console.stillReferenced': '以下手写文件仍引用该角色（未改动）：',
      'console.prompt': 'mod-studio',
      'batch.title': '批量编辑',
      'batch.selectAll': '全选',
      'batch.applied': '已把 {count} 项移动到 {pool}',
      'batch.deleted': '已删除 {count} 个预设',
      'pool.vanillaForbidden': '原版池子不可删除',
      'pool.default': '角色 / 默认池',
      'console.localizeResult': '补全了 {count} 个本地化文件',
      'console.translateResult': '翻译 {translated} 条 · 跳过 {skipped} 条 · 失败 {failed} 条',
      'console.syncResult': '写入 {written} · 更新 {updated} · 删除 {removed} · 冲突 {conflicts}',
      'console.settingsResult': '基础库：{library} · 外部依赖 {count} 个',
      'console.projectResult': '已打开工程 {id}',
      'console.scanResult': '扫描了 {files} 个文件',
      'console.enumResult': '已创建 {file}',
      'console.docResult': '读取 {path}',
      'console.parseResult': '解析出 {count} 个预设候选',
      'console.importResult': '导入 {count} 个预设，跳过 {skipped} 个',
      'console.previewResult': '预览 {count} 个生成文件，{diagnostics} 条诊断',
      'console.action.set-project': '打开工程',
      'console.action.clear-project': '移除工程',
      'console.action.scan': '重新扫描',
      'console.action.sync': '同步代码',
      'console.action.localize': '补全本地化',
      'console.action.translate-localization': '翻译本地化',
      'console.action.create-enum': '创建 Enum',
      'console.action.project-settings': '工程设置',
      'console.action.read-doc': '读取文档',
      'console.action.parse-design': '解析设计文档',
      'console.action.import-presets': '导入设计预设',
      'console.action.preview-generation': '预览生成',
      'console.action.create-project': '创建 Godot 工程',
      'console.action.project-defaults': '检测工程默认值',
      'console.action.read-doc': '读取文档',
      'nav.workspace': '工作区',
      'nav.content': '内容',
      'nav.reference': '参考',
      'nav.more': '更多',
      'overview.mod': 'Mod 清单',
      'overview.id': 'Mod id',
      'overview.namespace': '命名空间',
      'overview.csproj': 'C# 工程',
      'overview.godot': 'Godot 工程',
      'overview.dependencies': '依赖',
      'overview.library': '基础库',
      'overview.libraryNone': '无（纯原版）',
      'overview.libraryBase': 'BaseLib',
      'overview.libraryRitsu': 'RitsuLib',
      'overview.libraryAuto': '自动检测',
      'overview.libraryManual': '手动选择',
      'overview.detected': '检测到',
      'overview.externalDependencies': '外部库依赖',
      'overview.externalHint': '会写入 mod 清单的 dependencies；创作台不负责这些库的代码生成。',
      'overview.dependencyPlaceholder': '库 ID，例如 MyCoolLib',
      'overview.addDependency': '添加依赖',
      'overview.saveSettings': '保存工程设置',
      'overview.vanillaHint': '纯原版模式：代码同步为手动模式；创作台仍会按类名键写本地化草稿。',
      'overview.frameworkMissing': '当前选择的基础库还没有写入清单依赖。',
      'overview.invalidDependency': '依赖 ID 不合法。',
      'overview.settingsSaved': '工程设置已保存。',
      'designGen.button': '从设计生成',
      'designGen.title': '从设计文档生成预设',
      'designGen.hint': '把一份具体设计（单个角色/卡牌/遗物……）解析成可直接生成的预设。',
      'designGen.parse': '解析设计',
      'designGen.parsing': '解析中…',
      'designGen.needsParse': '先选择文档，再点「解析设计」查看候选。',
      'designGen.noDocs': '工程里还没有设计文档，请先在设计文档页新增。',
      'designGen.noCandidates': '文档中没有找到该类内容的候选。',
      'designGen.missingTitle': '条件不足',
      'designGen.missingHint': '请在设计中补全以下词条后重新解析：',
      'designGen.duplicateTitle': '名称已被占用',
      'designGen.duplicateRule': '将生成 {name}（自动追加 1、2、3… 避免重名）。',
      'designGen.acceptRename': '使用建议名称',
      'designGen.generate': '生成所选（{count}）',
      'designGen.imported': '已导入 {count} 个预设',
      'designGen.ready': '可生成',
      'overview.manifestSynced': '依赖清单已写入 mod 清单。',
      'overview.rewriteManifest': '重新写入清单',
      'overview.autoWriteHint': '选择基础库或增删依赖会立即写入 <mod>.json，无需再单独保存。',
      'overview.cardBase': '卡牌基类',
      'overview.pools': '卡池 / 遗物池 / 药水池',
      'overview.localization': '本地化文件',
      'overview.docs': '工程文档',
      'overview.entry': 'Mod 入口',
      'overview.entryFound': '找到 [ModInitializer] 入口',
      'overview.entryMissing': '未检测到 [ModInitializer] 入口',
      'overview.drafts': '草稿',
      'overview.scan': '代码类',
      'overview.compile': '编译测试',
      'overview.compileHint': '用 dotnet 编译整个工程，检查代码层面的错误；结果写入控制台。',
      'overview.compileRunning': '编译中…',
      'overview.compileOk': '编译测试通过',
      'overview.compileFail': '编译测试发现错误，详见控制台',
      'pool.subtab': '池子',
      'pool.hint': '原版池子来自已挂载的源码区，不可删除；创作台新增的池子位于 Scripts/Pools/。',
      'pool.empty': '还没有该类池子。',
      'pool.create': '新增池子',
      'pool.createHint': '只填类名，例如 HeroCardPool',
      'pool.delete': '删除池子',
      'pool.vanilla': '原版',
      'pool.mod': 'Mod 池',
      'pool.used': '被 {count} 项使用',
      'pool.inUse': '仍被预设引用，请先移出',
      'batch.selected': '已选 {count} 项',
      'batch.moveTo': '移动到池子',
      'batch.removeFromPool': '移出池子',
      'batch.delete': '删除所选',
      'batch.clear': '取消选择',
      'batch.deleteConfirm': '删除 {count} 个预设？下次同步会移除创作台拥有的生成文件与本地化条目。',
      'overview.keyStructures': '管理器 / 单例 / 事件管理器',
      'overview.lastSync': '上次同步',
      'overview.noLastSync': '尚未同步',
      'overview.heroKicker': '杀戮尖塔 2 创作工作区',
      'overview.heroBody': '扫描工程、扩充内容库、预览卡牌与遗物，准备好后再把生成代码写入工程。',
      'overview.cardStats': '内容库',
      'overview.implemented': '代码中',
      'overview.drafts': '预设',
      'overview.synced': '已同步',
      'overview.unsynced': '未同步',
      'overview.quickHint': '这些操作会直接写入工程；批量生成代码仍然只走「同步」。',
      'overview.library': '基础库',
      'overview.frames': '卡框素材',
      'overview.framesSource': '来自插件内置',
      'overview.framesBundled': '插件内置素材',
      'collection.add': '新建',
      'collection.empty': '还没有条目。',
      'collection.selectHint': '选择一行查看详情。',
      'collection.delete': '删除',
      'collection.duplicate': '复制',
      'collection.presets': '预设',
      'collection.enabled': '启用',
      'collection.disabled': '停用',
      'collection.noItems': '先用预设创建一个条目。',
      'character.title': '角色',
      'character.desc': '一个 mod 通常只定义一个角色。角色预设会同时创建或关联它的卡池。',
      'character.empty': '还没有角色预设。',
      'character.create': '创建角色预设',
      'character.defaultsHint': '创建角色时会同时在该角色卡池加入一张标准打击与一张标准防御，初始卡组各 4 张。',
      'character.savePreset': '保存预设',
      'character.saved': '预设已保存。',
      'character.savedList': '已保存的角色预设',
      'character.savedNone': '还没有保存的角色预设。填写表单后点「保存预设」。',
      'character.loadPreset': '载入',
      'character.unsaved': '未保存',
      'character.detect': '重新检测',
      'character.detectHint': '重新扫描工程，检测到刚生成或手动加入的角色类。',
      'character.deletePreset': '删除已保存预设',
      'preset.generate': '生成',
      'preset.generating': '生成中…',
      'preset.generated': '已生成 {count} 个文件。',
      'preset.generateHint': '生成该预设的代码与本地化。',
      'character.delete': '删除角色',
      'character.deleteWarn': '删除角色可能会导致整个工程发生不可逆的重大改变。',
      'character.deleteScope': '只删除该角色类以及属于它的类：它的卡牌池、遗物池、药水池，以及注册进这三个池的所有卡牌、遗物、药水。工程本身、其它类与手写文件都不动；该角色的预设会从预设列表移除。',
      'character.deleteConfirm': '永久删除',
      'character.deleteDone': '角色已删除',
      'character.deleteReferences': '以下手写文件仍引用该角色（未改动）',
      'character.deleteKept': '以下角色类文件是手写的，已保留（需要时请自行删除）',
      'character.deleteBackup': '已删除的文件备份在',
      'character.project': '工程角色',
      'character.projectHint': '从本工程的 C# 类和本地化读取。',
      'character.fromProject': '基于该角色创建预设',
      'character.applyProject': '复制工程数值',
      'character.preset': '创作台预设',
      'character.noProject': '工程中没有检测到角色类。',
      'character.status': '同步状态',
      'character.pools': '卡池',
      'character.expand': '展开详情',
      'character.collapse': '收起详情',
      'character.details': '角色详情',
      'character.startingCards': '起始卡牌',
      'character.startingRelics': '起始遗物',
      'character.none': '未检测到',
      'field.className': '类名',
      'field.title': '名称',
      'field.description': '描述',
      'field.cost': '费用',
      'field.type': '类型',
      'field.rarity': '稀有度',
      'field.target': '目标',
      'target.anyEnemy': '任意敌人',
      'target.allEnemies': '全体敌人',
      'target.randomEnemy': '随机敌人',
      'target.anyAlly': '任意非自身友方单位',
      'target.allAllies': '全体友方单位',
      'target.anyPlayer': '任意玩家',
      'target.self': '自身',
      'target.none': '无目标',
      'target.targetedNoCreature': '指定位置（无生物）',
      'target.osty': '奥斯提',
      'card.targetHint': '卡牌目标决定伤害对象与状态的默认目标；每个状态效果可以在下方单独覆盖。',
      'field.pool': '卡池类',
      'field.damage': '伤害',
      'field.block': '格挡',
      'field.upgradeDamage': '升级 +伤害',
      'field.starter': '起始卡/遗物',
      'field.starterCount': '起始数量',
      'field.shop': '可在商店出现',
      'field.enabled': '生成代码',
      'field.flavor': '风味文本',
      'field.cards': '抽牌数',
      'field.usage': '使用方式',
      'field.act': '章节',
      'field.extraText': '额外卡牌文本',
      'field.maxHp': '初始生命',
      'field.startingGold': '初始金币',
      'field.gender': '性别',
      'field.color': '颜色 (hex)',
      'field.cardPool': '卡池',
      'field.relicPool': '遗物池',
      'field.potionPool': '药水池',
      'field.hits': '攻击次数',
      'field.hasAttack': '有攻击',
      'field.hasBlock': '有格挡',
      'field.upgradeBlock': '升级 +格挡',
      'field.effect': '附加效果',
      'field.effectValue': '效果数值',
      'field.upgradeEffect': '升级 +效果',
      'field.portrait': '卡图路径',
      'field.frame': '卡框路径',
      'field.draw': '抽牌',
      'field.energy': '获得能量',
      'field.upgradeDraw': '升级 +抽牌',
      'field.upgradeEnergy': '升级 +能量',
      'field.customText': '额外描述行',
      'field.icon': '小图标路径',
      'field.iconOutline': '轮廓图标路径',
      'field.bigIcon': '大图标路径',
      'field.powerType': '状态类型',
      'field.stackType': '叠层方式',
      'field.instanceType': '实例方式',
      'field.effectType': '效果类型',
      'field.timing': '触发时机',
      'field.value': '数值',
      'field.smartDescription': '动态描述',
      'field.sourcePath': '来源文件',
      'field.docTitle': '标题',
      'field.docKind': '类型',
      'field.docVersion': '版本',
      'field.docStatus': '状态',
      'field.docContent': '设计内容（Markdown）',
      'field.docAcceptance': '审查 / 验收要点',
      'code.search': '搜索类名、命名空间、文件…',
      'code.all': '全部类型',
      'code.kind.character': '角色',
      'code.kind.card': '卡牌',
      'code.kind.cardBase': '卡牌基类',
      'code.kind.relic': '遗物',
      'code.kind.power': '状态',
      'code.kind.potion': '药水',
      'code.kind.event': '事件',
      'code.kind.enchantment': '附魔',
      'code.kind.pool': '卡池',
      'code.kind.relicPool': '遗物池',
      'code.kind.potionPool': '药水池',
      'code.kind.manager': '管理器',
      'code.kind.singleton': '单例',
      'code.kind.eventManager': '事件管理器',
      'code.kind.other': '其他',
      'code.onlyKey': '只看关键结构（Manager / 单例 / 事件管理器）',
      'code.detail': '类详情',
      'code.empty': '没有匹配的类。',
      'code.hint': '已扫描的声明、单例/Manager 类与注册注解。',
      'design.title': '设计文档',
      'design.desc': '存放设计目标、内容范围、合法性约束与验收要点；后续审查用它对比实际制作出的 mod。',
      'design.empty': '还没有设计文档。',
      'design.create': '新建设计文档',
      'design.baseline': '从当前草稿生成基线',
      'design.preview': '预览',
      'design.edit': '编辑',
      'design.delete': '删除',
      'design.duplicate': '复制',
      'design.select': '选择一个设计文档进行编辑。',
      'design.updated': '更新于',
      'design.projectDocs': '工程文档',
      'design.importHint': 'Markdown/文本可以直接吸收为设计文档；DOCX/PDF 以来源引用方式登记。',
      'design.absorb': '吸收',
      'design.append': '追加到当前',
      'design.reference': '引用',
      'design.referenceHint': 'DOCX/PDF 只登记为来源引用；完整内容请在外部打开。',
      'design.externalPlaceholder': '外部文档绝对路径（或 ~/...）',
      'design.absorbExternal': '吸收外部文档',
      'design.referenceExternal': '引用外部文档',
      'design.imported': '已导入设计文档',
      'design.source': '来源',
      'design.noDocs': '工程中没有找到文档。',
      'design.fromFile': '来自文件',
      'design.unsupported': '该格式仅登记引用，不解析正文。',
      'design.currentDocMissing': '请先选择一个设计文档。',
      'design.parse': '解析为预设',
      'design.parseResult': '设计解析器',
      'design.parseReview': '导入前先复核候选；不确定的类名与无法生成的原句会明确提示。',
      'design.parseAll': '全选',
      'design.parseClear': '取消全选',
      'design.parseImport': '导入 {count} 项',
      'design.parsePreview': '预览生成',
      'design.parseClose': '关闭',
      'design.parseEmpty': '没有找到预设候选。请使用文档约定的标题、字段列表或表格格式。',
      'design.parseNoneSelected': '请至少选择一个候选。',
      'design.parseImported': '已导入 {count} 个预设；跳过 {skipped} 个。',
      'design.parseGeneration': '生成管线',
      'concept.title': '概念设计参考',
      'concept.advisory': '仅供参考，不作强制。实现可以偏离，概念设计也会随开发推进调整。',
      'concept.empty': '还没有概念设计参考。选择一份概念设计文档，把它的创作意图记录在本工程旁边。',
      'concept.use': '设为概念参考',
      'concept.refresh': '从来源刷新',
      'concept.remove': '移除参考',
      'concept.revision': '修订 {n}',
      'concept.stale': '来源已变化，刷新后更新',
      'concept.sourceMissing': '来源文件已不存在，已存参考不变',
      'concept.saved': '已保存概念参考（修订 {n}）。',
      'concept.removed': '已移除概念参考。',
      'concept.philosophy': '设计理念',
      'concept.derived': '由结构推断',
      'concept.stated': '原文陈述',
      'concept.pillars': '体系支柱',
      'concept.coreLoop': '核心循环',
      'concept.resources': '资源层',
      'concept.principles': '设计原则',
      'concept.nonGoals': '非目标',
      'concept.open': '待定方向',
      'concept.source': '来源',
      'concept.previewOnly': '该操作只读取与归纳文档，不会写入 mod 工程。',
      'concept.externalHint': '可以引用本机任意位置的 DOCX 或 Markdown 概念设计。',
      'design.kind.character': '角色', 'design.kind.cards': '卡牌', 'design.kind.relics': '遗物',
      'design.kind.powers': '状态', 'design.kind.potions': '药水', 'design.kind.events': '事件',
      'design.kind.enchantments': '附魔',
      'semantic.title': '语义效果',
      'semantic.hint': '结构化字段没有覆盖的高级效果；同步时由语义管线降级为 C# 命令。',
      'semantic.placeholder': 'heal 5\nmaxhp 3\ngold 20\npower 2 Vulnerable x1 AllEnemies',
      'semantic.format': '每行一个效果：动作 数值 [状态] [x次数] [目标]。支持：damage、block、draw、energy、stars、power、heal、maxhp、gold、losehp、forge、summon。',
      'semantic.none': '没有高级效果。',
      'sync.diagnostics': '生成诊断',
      'card.globalFrame': '全局卡框',
      'card.implemented': '代码中已存在',
      'card.notImplemented': '仅草稿',
      'card.search': '搜索名称、类名或描述…',
      'card.rarityAll': '全部稀有度',
      'card.poolType': '池类型',
      'card.poolAll': '全部池',
      'card.poolCharacter': '角色卡池',
      'card.poolColorless': '无色卡池',
      'card.poolDerived': '衍生 / Token 卡池',
      'card.poolOther': '其他自定义卡池',
      'card.poolUnassigned': '未分类',
      'card.poolClass': '卡池类',
      'card.typeAll': '全部类型',
      'card.art': '卡图',
      'card.framePreview': '卡框预览',
      'card.newPreset': '新增卡牌预设',
      'card.presetDesc': '先组合效果，描述会按字段自动生成，也可以手动改写。',
      'card.editPreset': '编辑预设',
      'card.createDraft': '从该类创建草稿',
      'card.saveToLibrary': '加入卡牌库',
      'card.generateDescription': '按效果生成描述',
      'card.manual': '手动描述',
      'card.auto': '自动生成',
      'card.descriptionHint': '用语参考游戏本地化与通用 mod 文案规范；使用 {Damage:diff()} 这类动态变量。',
      'card.customEffect': '自定义效果说明',
      'card.effects': '效果',
      'card.powers': '施加 / 获得状态',
      'card.addPower': '添加状态效果',
      'card.powerName': '状态类',
      'card.powerAmount': '基础层数',
      'card.powerUpgrade': '升级增加',
      'card.powerTarget': '施加给',
      'card.powerFollowCard': '跟随卡牌目标',
      'card.powerBase': '基础',
      'card.powerSummary': '基础：{base} · 升级后：{upgraded}',
      'card.powerUpgradeHint': '第二个数字只在升级后追加；打开「显示升级后预览」即可验证。',
      'card.powerTargetHint': '默认跟随卡牌目标；在这里选择则只覆盖本状态的目标。',
      'card.previewUpgraded': '显示升级后预览',
      'card.previewBase': '显示基础预览',
      'card.powerEnemy': '敌人',
      'card.powerSelf': '自身',
      'card.noPowers': '没有状态效果。',
      'card.attackSection': '攻击',
      'card.blockSection': '格挡',
      'card.resourceSection': '抽牌与能量',
      'card.artSection': '卡图与卡框',
      'card.defaultArt': '默认卡图',
      'card.localization': '本地化键',
      'card.sourceCode': '来源',
      'card.preview': '实时预览',
      'card.invalidClass': '类名必须是合法的 C# 标识符。',
      'card.duplicateSuffix': '副本',
      'card.imported': '已创建草稿。若要生成新卡，请改名。',
      'card.projectOnly': '代码中定义',
      'card.draftOnly': '预设未同步',
      'card.count': '共 {count} 张',
      'card.presetTitle': '卡牌预设',
      'card.detail': '卡牌详情',
      'card.upgradeBefore': '升级前',
      'card.upgradeAfter': '升级后',
      'card.libraryUpgrade': '库内',
      'card.detailUpgrade': '详情',
      'card.view': '卡牌大小',
      'card.viewSmall': '小图标',
      'card.viewMedium': '大图标',
      'card.viewLarge': '超大图标',
      'card.viewList': '详细信息',
      'card.listHint': '名称、费用、类型与描述同排显示',
      'card.keywordLibrary': '关键词与变量',
      'card.keywordLibHint': '汇总游戏原版、mod 本地化与创作台预设中的全部卡牌关键词和动态变量。',
      'card.keywords': '卡牌关键词',
      'card.addKeyword': '添加关键词',
      'card.newKeyword': '新增关键词预设',
      'card.editKeyword': '编辑关键词',
      'card.noKeywords': '尚未选择关键词。',
      'card.keywordHint': '前序关键词显示在效果描述上方，后序关键词显示在下方，同类按英文名首字母排序。',
      'card.upgradeAdded': '升级后追加',
      'card.upgradeRemoved': '升级后移除',
      'card.dynamicVars': '动态变量',
      'card.hoverTips': '悬浮提示（ExtraHoverTips）',
      'card.hoverTipsHint': '勾选的静态提示会生成 HoverTipFactory 调用，能量提示使用角色能量图标。',
      'card.newTip': '新增悬浮提示预设',
      'card.editTip': '编辑悬浮提示',
      'card.tipKey': '本地化键',
      'card.tipLabel': '标题',
      'card.tipDescription': '描述',
      'card.tipHint': '自定义提示会写入 static_hover_tips.json，并生成 HoverTipFactory.Static(ModHoverTips.X) 条目。',
      'card.noTips': '尚未选择悬浮提示。',
      'card.addDynamicVar': '添加动态变量',
      'card.newVariable': '新增动态变量预设',
      'card.editVariable': '编辑动态变量',
      'card.noVariables': '没有额外动态变量。',
      'card.varHint': '数值会以 {Key:diff()} 占位符参与描述，升级通过 DynamicVars[Key] 写入。',
      'card.varClass': '变量类名',
      'card.varKey': '变量键',
      'card.varValue': '基础数值',
      'card.varUpgrade': '升级 +',
      'card.varDescription': '悬浮提示描述',
      'card.searchKeywords': '搜索关键词…',
      'card.searchVariables': '搜索变量与提示…',
      'card.keywordCount': '共 {count} 个关键词',
      'card.variableCount': '共 {count} 个变量',
      'card.prefixKeywords': '前序行',
      'card.suffixKeywords': '后序行',
      'card.diffUp': '升级后变化',
      'card.diffDown': '升级前变化',
      'card.origin': '来源',
      'card.originGame': '游戏原版',
      'card.originMod': '当前 mod',
      'card.originCustom': '创作台预设',
      'card.keywordCode': '代码引用',
      'card.keywordLocKey': '本地化键',
      'card.keywordPosition': '显示位置',
      'card.positionBefore': '描述上方',
      'card.positionAfter': '描述下方',
      'card.keywordHolder': '所属类',
      'card.keywordField': '字段名',
      'card.keywordKey': '自定义枚举名',
      'card.keywordLabel': '显示名称',
      'card.keywordDescription': '关键词描述',
      'card.variableTips': '变量与悬浮提示',
      'card.tipTab': '其他提示',
      'card.tipCount': '提示',
      'card.newKeywordDone': '关键词预设已保存到创作台。',
      'card.newVariableDone': '动态变量预设已保存到创作台。',
      'card.addPowerInline': '直接新增状态',
      'card.addPowerInlineHint': '新状态会加入状态库，并自动选中给这张卡。',
      'card.modalClose': '关闭',
      'card.keywordSourceHint': '游戏原版数据来自源码区本地化；mod 数据会与原版合并。',
      'card.codeHint': '同步时会生成 C# 定义类并写入对应的本地化条目。',
      'card.listDescription': '描述',
      'potion.newPreset': '新增药水预设',
      'potion.presetTitle': '药水预设',
      'potion.presetDesc': '药水字段对应 PotionModel：稀有度、使用方式、目标、图标与动态数值。',
      'potion.usage': '使用方式',
      'potion.target': '目标',
      'potion.cards': '抽牌数',
      'potion.energy': '获得能量',
      'potion.heal': '治疗量',
      'potion.icon': '药水图片',
      'potion.outline': '轮廓图片',
      'potion.saveToLibrary': '加入药水库',
      'potion.editPreset': '编辑预设',
      'potion.createDraft': '从该药水创建草稿',
      'potion.search': '搜索药水…',
      'potion.count': '共 {count} 瓶',
      'potion.detail': '药水详情',
      'potion.rarityAll': '全部稀有度',
      'potion.preview': '药水预览',
      'enchant.newPreset': '新增附魔预设',
      'enchant.presetTitle': '附魔预设',
      'enchant.presetDesc': '附魔会附加卡牌文本和钩子。设置图标、数值显示与额外文本。',
      'enchant.icon': '附魔图标',
      'enchant.showAmount': '在卡面上显示数值',
      'enchant.extraCardText': '额外卡牌文本',
      'enchant.saveToLibrary': '加入附魔库',
      'enchant.editPreset': '编辑预设',
      'enchant.createDraft': '从该附魔创建草稿',
      'enchant.search': '搜索附魔…',
      'enchant.count': '共 {count} 个',
      'enchant.detail': '附魔详情',
      'enchant.preview': '附魔预览',
      'relic.newPreset': '新增遗物预设',
      'relic.presetDesc': '字段对应遗物基类：稀有度、图标、动态数值、触发时机与风味文本。',
      'relic.effect': '战斗效果',
      'relic.value': '效果数值',
      'relic.timing': '触发时机',
      'relic.turnStart': '回合开始',
      'relic.combatVictory': '战斗结束',
      'relic.pickup': '拾取时',
      'relic.powerName': '状态类',
      'relic.icon': '小图标',
      'relic.iconOutline': '轮廓图标',
      'relic.bigIcon': '大图标',
      'relic.saveToLibrary': '加入遗物库',
      'relic.generateDescription': '生成描述',
      'relic.fields': '遗物字段参考',
      'relic.fieldsHint': '这些字段来自 RelicModel 与生成模板。',
      'relic.flavorHint': '一句短风味文本，不是机制描述。',
      'relic.editPreset': '编辑预设',
      'relic.createDraft': '从该类创建草稿',
      'relic.search': '搜索遗物…',
      'relic.allRarities': '全部稀有度',
      'relic.poolType': '遗物池类型',
      'relic.poolAll': '全部遗物池',
      'relic.poolCharacter': '角色遗物池',
      'relic.poolShared': '共享遗物池',
      'relic.poolEvent': '事件 / 先古遗物池',
      'relic.poolOther': '其他遗物池',
      'relic.poolUnassigned': '未分类',
      'relic.detail': '遗物详情',
      'relic.count': '共 {count} 件',
      'relic.imported': '已创建草稿。若要生成新遗物，请改名。',
      'relic.projectOnly': '代码中定义',
      'relic.draftOnly': '预设未同步',
      'relic.presetTitle': '遗物预设',
      'power.newPreset': '新增状态预设',
      'power.presetDesc': '状态即战斗中的图标。设置类型、叠层方式、图标与文本。',
      'power.type': '状态类型',
      'power.stack': '叠层方式',
      'power.instance': '实例方式',
      'power.icon': '小图标',
      'power.bigIcon': '大图标',
      'power.smartDescription': '动态描述',
      'power.remoteDescription': '联机描述',
      'power.saveToLibrary': '加入状态库',
      'power.editPreset': '编辑预设',
      'power.createDraft': '从该类创建草稿',
      'power.search': '搜索状态…',
      'power.count': '共 {count} 个',
      'power.detail': '状态详情',
      'power.projectOnly': '代码中定义',
      'power.imported': '已创建草稿。若要生成新状态，请改名。',
      'power.buff': '增益',
      'power.debuff': '减益',
      'power.other': '中性',
      'power.presetTitle': '状态预设',
      'status.synced': '已同步',
      'status.unsynced': '未同步',
      'status.code': '代码中',
      'status.draft': '草稿',
      'status.syncedTitle': '已由创作台生成，并记录在清单中。',
      'status.unsyncedTitle': '只是预设；按「同步到代码」后才会写入。',
      'status.codeTitle': '工程里已有该类，但不属于创作台生成的文件。',
      'page.library': '库',
      'page.preset': '预设',
      'page.count': '按稀有度与名称排序',
      'page.filtered': '当前 {count}',
      'knowledge.basics': '基础',
      'knowledge.ritsulib': 'RitsuLib 总览',
      'knowledge.ritsulib-start': 'RitsuLib 入门',
      'knowledge.ritsulib-content': '内容制作',
      'knowledge.ritsulib-systems': '玩法系统',
      'knowledge.ritsulib-tools': '模组工具',
      'knowledge.card-text': '卡牌描述规范',
      'knowledge.relic-text': '遗物描述与字段',
      'knowledge.description-text': '变量与富文本描述',
      'knowledge.code-generation': '代码生成规范',
      'knowledge.group.start': '开始',
      'knowledge.group.content': '内容',
      'knowledge.group.systems': '玩法',
      'knowledge.group.tools': '工具',
      'knowledge.group.reference': '参考',
      'knowledge.loading': '加载中…',
      'knowledge.error': '无法加载知识页。',
      'more.title': '扩展位',
      'more.body': '这里列出 mod 以后可能新增的内容类型；目前均不生成代码。',
      'more.orbs': '充能球',
      'more.ancients': '先古之民',
      'more.monsters': '怪物 / 遭遇',
      'more.timeline': '时间线 / 纪元',
      'more.audio': '音频 / FMOD',
      'more.planned': '预留',
      'common.loading': '加载中…',
      'common.retry': '重试',
      'common.save': '保存',
      'common.cancel': '取消',
      'common.close': '关闭',
      'common.collapse': '收起',
      'common.expand': '展开',
      'common.error': '出错了',
      'common.select': '选择条目查看详情。',
      'common.none': '无',
      'common.more': '更多',
      'common.refresh': '刷新',
      'common.open': '打开',
      'common.copy': '复制',
      'common.unsaved': '有未保存修改',
      'common.done': '完成',
    }

    const ICONS = {
      dashboard: '<rect width="7" height="9" x="3" y="3" rx="1" /> <rect width="7" height="5" x="14" y="3" rx="1" /> <rect width="7" height="9" x="14" y="12" rx="1" /> <rect width="7" height="5" x="3" y="16" rx="1" />',
      docs: '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" /> <path d="M14 2v5a1 1 0 0 0 1 1h5" /> <path d="M10 9H8" /> <path d="M16 13H8" /> <path d="M16 17H8" />',
      user: '<circle cx="12" cy="8" r="5" /> <path d="M20 21a8 8 0 0 0-16 0" />',
      cards: '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z" /> <path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12" /> <path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17" />',
      power: '<path d="M15.914 4a1.5 1.5 0 0 0-2.474-1.561l-9 9A1.5 1.5 0 0 0 5.5 14h4.002a.5.5 0 0 1 .471.666L8.086 20a1.5 1.5 0 0 0 2.475 1.56l9-9A1.5 1.5 0 0 0 18.5 10h-3.997a.5.5 0 0 1-.472-.667z" />',
      relic: '<path d="M10.5 3 8 9l4 13 4-13-2.5-6" /> <path d="M17 3a2 2 0 0 1 1.6.8l3 4a2 2 0 0 1 .013 2.382l-7.99 10.986a2 2 0 0 1-3.247 0l-7.99-10.986A2 2 0 0 1 2.4 7.8l2.998-3.997A2 2 0 0 1 7 3z" /> <path d="M2 9h20" />',
      event: '<path d="M8 2v3" /> <path d="M16 2v3" /> <rect x="3" y="3" width="18" height="18" rx="2" /> <path d="M3 9h18" /> <path d="M8 13h.01" /> <path d="M12 13h.01" /> <path d="M16 13h.01" /> <path d="M8 17h.01" /> <path d="M12 17h.01" /> <path d="M16 17h.01" />',
      potion: '<path d="M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2" /> <path d="M6.453 15h11.094" /> <path d="M8.5 2h7" />',
      enchant: '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" /> <path d="M20 2v4" /> <path d="M22 4h-4" /> <circle cx="4" cy="20" r="2" />',
      code: '<path d="m18 16 4-4-4-4" /> <path d="m6 8-4 4 4 4" /> <path d="m14.5 4-5 16" />',
      book: '<path d="M12 5v16" /> <path d="M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z" />',
      more: '<circle cx="12" cy="12" r="1" /> <circle cx="19" cy="12" r="1" /> <circle cx="5" cy="12" r="1" />',
      plus: '<path d="M5 12h14" /> <path d="M12 5v14" />',
      refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /> <path d="M21 3v5h-5" /> <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" /> <path d="M8 16H3v5" />',
      folder: '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />',
      check: '<path d="M20 6 9 17l-5-5" />',
      alert: '<circle cx="12" cy="12" r="10" /> <line x1="12" x2="12" y1="8" y2="12" /> <line x1="12" x2="12.01" y1="16" y2="16" />',
      dot: '<circle cx="12" cy="12" r="10" />',
      search: '<path d="m21 21-4.34-4.34" /> <circle cx="11" cy="11" r="8" />',
      image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2" /> <circle cx="9" cy="9" r="2" /> <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />',
      scroll: '<path d="M15 12h-5" /> <path d="M15 8h-5" /> <path d="M19 17V5a2 2 0 0 0-2-2H4" /> <path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3" />',
      sword: '<path d="m11 19-6-6" /> <path d="m5 21-2-2" /> <path d="m8 16-4 4" /> <path d="M9.5 17.5 20.414 6.586A2 2 0 0 0 21 5.172V3h-2.172a2 2 0 0 0-1.414.586L6.5 14.5" />',
      shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />',
      heart: '<path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5" />',
      coins: '<path d="M13.744 17.736a6 6 0 1 1-7.48-7.48" /> <path d="M15 6h1v4" /> <path d="m6.134 14.768.866-.5 2 3.464" /> <circle cx="16" cy="8" r="6" />',
      wand: '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72" /> <path d="m14 7 3 3" /> <path d="M5 6v4" /> <path d="M19 14v4" /> <path d="M10 2v2" /> <path d="M7 8H3" /> <path d="M21 16h-4" /> <path d="M11 3H9" />',
      chevron: '<path d="m9 18 6-6-6-6" />',
      back: '<path d="m12 19-7-7 7-7" /> <path d="M19 12H5" />',
      save: '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" /> <path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7" /> <path d="M7 3v4a1 1 0 0 0 1 1h7" />',
      download: '<path d="M12 15V3" /> <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /> <path d="m7 10 5 5 5-5" />',
      upload: '<path d="M12 3v12" /> <path d="m17 8-5-5-5 5" /> <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />',
      close: '<path d="M18 6 6 18" /> <path d="m6 6 12 12" />',
      eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" /> <circle cx="12" cy="12" r="3" />',
      edit: '<path d="M13 21h8" /> <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />',
      trash: '<path d="M10 11v6" /> <path d="M14 11v6" /> <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /> <path d="M3 6h18" /> <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />',
      copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2" /> <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />',
      package: '<path d="M12 22v-9" /> <path d="M15.17 2.21a1.67 1.67 0 0 1 1.63 0L21 4.57a1.93 1.93 0 0 1 0 3.36L8.82 14.79a1.66 1.66 0 0 1-1.64 0L3 12.43a1.93 1.93 0 0 1 0-3.36z" /> <path d="M20 13v3.87a2.06 2.06 0 0 1-1.11 1.83l-6 3.08a1.93 1.93 0 0 1-1.78 0l-6-3.08A2.06 2.06 0 0 1 4 16.87V13" />',
      library: '<path d="m16 6 4 14" /> <path d="M12 6v14" /> <path d="M8 8v12" /> <path d="M4 4v16" />',
      gauge: '<path d="m12 14 4-4" /> <path d="M3.34 19a10 10 0 1 1 17.32 0" />',
      link: '<path d="m11 6 1.5-1.5a5 5 0 0 1 8.415 3.51A5 5 0 0 1 19.5 11.5L18 13" /> <path d="m13 18-1.5 1.5a5 5 0 0 1-8.415-3.51A5 5 0 0 1 4.5 12.5L6 11" /> <path d="m9 15 6-6" />',
      warning: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /> <path d="M12 9v4" /> <path d="M12 17h.01" />',
      checkCircle: '<circle cx="12" cy="12" r="10" /> <path d="m16 9-5.5 5.5L8 12" />',
    }

    function Icon({ name, size = 18, className }) {
      return h('svg', {
        className: className ? `ms2-icon ${className}` : 'ms2-icon',
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        dangerouslySetInnerHTML: { __html: ICONS[name] || ICONS.wand },
      })
    }

    const CARD_TYPES = ['Attack', 'Skill', 'Power', 'Status', 'Curse', 'Quest']
    const CARD_RARITIES = ['Basic', 'Common', 'Uncommon', 'Rare', 'Ancient', 'Event', 'Token', 'Status', 'Curse', 'Quest']
    const CODE_KINDS = ['character', 'card', 'cardBase', 'relic', 'power', 'potion', 'event', 'enchantment', 'pool', 'relicPool', 'potionPool', 'manager', 'singleton', 'eventManager', 'other']
    const CARD_POOL_KINDS = ['all', 'character', 'colorless', 'derived', 'other']
    const RELIC_POOL_KINDS = ['all', 'character', 'shared', 'event', 'other']
    function codeKindLabel(t, kind) {
      return t(`code.kind.${kind}`) || String(kind)
    }
    function poolKindLabel(t, prefix, kind) {
      return t(`${prefix}.pool${kind[0].toUpperCase()}${kind.slice(1)}`) || String(kind)
    }
    const CARD_TARGETS = ['AnyEnemy', 'AllEnemies', 'RandomEnemy', 'AnyAlly', 'AllAllies', 'AnyPlayer', 'Self', 'None', 'TargetedNoCreature', 'Osty']
    const POWER_TARGETS = ['card', 'AnyEnemy', 'AllEnemies', 'RandomEnemy', 'AnyAlly', 'AllAllies', 'AnyPlayer', 'Self', 'Osty']
    const TARGET_LABEL_KEY = {
      AnyEnemy: 'target.anyEnemy', AllEnemies: 'target.allEnemies', RandomEnemy: 'target.randomEnemy',
      AnyAlly: 'target.anyAlly', AllAllies: 'target.allAllies', AnyPlayer: 'target.anyPlayer',
      Self: 'target.self', None: 'target.none', TargetedNoCreature: 'target.targetedNoCreature', Osty: 'target.osty',
    }
    const TARGET_ZH = {
      AnyEnemy: '一名敌人', AllEnemies: '所有敌人', RandomEnemy: '随机一名敌人',
      AnyAlly: '一名友方单位', AllAllies: '所有友方单位', AnyPlayer: '一名玩家',
      Self: '自身', None: '目标', TargetedNoCreature: '目标', Osty: '奥斯提',
    }

    function targetLabel(t, value) {
      return TARGET_LABEL_KEY[value] ? t(TARGET_LABEL_KEY[value]) : String(value || '')
    }

    function powerTargetsForCard(cardTarget) {
      const values = POWER_TARGETS.filter((value) => ['card', 'Self', 'AllEnemies', 'RandomEnemy', 'AllAllies'].includes(value))
      if (cardTarget === 'AnyEnemy' || cardTarget === 'RandomEnemy') values.push('AnyEnemy')
      if (cardTarget === 'AnyAlly') values.push('AnyAlly')
      if (cardTarget === 'AnyPlayer') values.push('AnyPlayer')
      if (cardTarget === 'Osty') values.push('Osty')
      return values
    }

    function targetPrefixForDescription(target) {
      return ({
        AllEnemies: '对所有敌人',
        AllAllies: '对所有友方单位',
        AnyAlly: '对一名友方单位',
        AnyPlayer: '对一名玩家',
        RandomEnemy: '对随机一名敌人',
        Self: '对自身',
        Osty: '对奥斯提',
      })[target] || ''
    }

    function powerTargetForDescription(power, cardTarget) {
      const value = power?.target
      if (!value || value === 'card' || value === 'enemy') return cardTarget === 'None' ? 'Self' : cardTarget
      if (value === 'self') return 'Self'
      return value
    }
    const RELIC_RARITIES = ['Starter', 'Common', 'Uncommon', 'Rare', 'Boss', 'Shop', 'Event', 'Ancient']
    const POTION_RARITIES = ['Common', 'Uncommon', 'Rare']
    const GENDERS = ['Masculine', 'Feminine', 'Neutral']
    const POWER_TYPES = ['Buff', 'Debuff', 'None']
    const STACK_TYPES = ['Counter', 'Single', 'None']
    const INSTANCE_TYPES = ['None', 'Instanced']
    const RELIC_EFFECTS = ['draw', 'energy', 'block', 'heal', 'maxhp', 'gold', 'power', 'none']

    const RARITY_RANK = { None: 99, Starter: 0, Basic: 0, Common: 1, Uncommon: 2, Rare: 3, Ancient: 4, Event: 5, Token: 6, Status: 7, Curse: 8, Quest: 9, Boss: 5, Shop: 6 }
    const RARITY_LABEL = { Basic: '基础', Starter: '初始', Common: '普通', Uncommon: '罕见', Rare: '稀有', Ancient: '先古', Event: '事件', Token: '衍生', Status: '状态', Curse: '诅咒', Quest: '任务', Boss: 'Boss', Shop: '商店', None: '无' }
    const TYPE_LABEL = { Attack: '攻击', Skill: '技能', Power: '能力', Status: '状态', Curse: '诅咒', Quest: '任务' }
    const KEYWORD_LABELS = { Exhaust: '消耗', Ethereal: '虚无', Innate: '固有', Unplayable: '不能被打出', Retain: '保留', Sly: '奇巧', Eternal: '永恒' }
    const KEYWORD_POSITION = {
      Ethereal: 'before', Sly: 'before', Retain: 'before', Innate: 'before', Unplayable: 'before',
      Exhaust: 'after', Eternal: 'after',
    }
    const KEYWORD_RAIL = {
      before: { color: 'gold', title: '前序', hint: '描述上方' },
      after: { color: 'red', title: '后序', hint: '描述下方' },
    }
    const CARD_VIEWS = [
      ['small', 'card.viewSmall', 'cards'],
      ['medium', 'card.viewMedium', 'cards'],
      ['large', 'card.viewLarge', 'cards'],
      ['list', 'card.viewList', 'library'],
    ]
    const POTION_USAGES = ['CombatOnly', 'AnyTime', 'Automatic', 'None']
    const POTION_TARGETS = ['Self', 'AnyEnemy', 'AllEnemies', 'None']
    const HOVER_TIP_OPTIONS = [
      ['energy', '角色能量'],
      ['static:Block', '格挡'],
      ['static:Forge', '铸造'],
      ['static:SummonStatic', '召唤'],
      ['static:ReplayStatic', '重放'],
      ['static:Stun', '击晕'],
      ['static:Transform', '变化'],
      ['static:Channeling', '生成'],
      ['static:Evoke', '激发'],
      ['static:Cook', '烹饪'],
      ['static:Fatal', '斩杀'],
      ['static:CardReward', '卡牌奖励'],
    ]
    const EFFECT_LABEL = { draw: '抽牌', energy: '能量', block: '格挡', heal: '治疗', maxhp: '最大生命', gold: '金币', power: '状态', none: '无' }
    const TIMING_LABEL = { 'turn-start': '回合开始', 'combat-victory': '战斗结束', pickup: '拾取时' }
    const VIEW_STORAGE_KEY = 'modstudio.card.view'

    const COMMON_POWERS = ['Vulnerable', 'Weak', 'Strength', 'Dexterity', 'Poison', 'Frail', 'Artifact', 'Regen', 'Thorns', 'Intangible']
    const POWER_META = {
      Vulnerable: { label: '易伤', mode: 'debuff', description: '受到的攻击伤害增加 50%。' },
      Weak: { label: '虚弱', mode: 'debuff', description: '造成的攻击伤害降低 25%。' },
      Frail: { label: '脆弱', mode: 'debuff', description: '获得的格挡降低 25%。' },
      Poison: { label: '中毒', mode: 'debuff', description: '回合开始时失去等量生命，然后层数减 1。' },
      Strength: { label: '力量', mode: 'buff', description: '每层使攻击伤害增加 1。' },
      Dexterity: { label: '敏捷', mode: 'buff', description: '每层使获得的格挡增加 1。' },
      Artifact: { label: '人工制品', mode: 'buff', description: '抵消下一次负面状态。' },
      Regen: { label: '再生', mode: 'buff', description: '回合结束时回复等量生命，然后层数减 1。' },
      Thorns: { label: '荆棘', mode: 'buff', description: '受到攻击时对攻击者造成等量伤害。' },
      Intangible: { label: '无实体', mode: 'buff', description: '受到的伤害降为 1，回合结束时层数减 1。' },
    }

    function uid() {
      if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID()
      return `draft-${Date.now()}-${Math.random().toString(36).slice(2)}`
    }

    function emptyDrafts() {
      return {
        version: 2, character: null, cards: [], relics: [], powers: [], potions: [], events: [], enchantments: [],
        keywords: [], variables: [], tips: [],
        design: [], settings: { cardFrame: '', relicFrame: '' },
      }
    }

    function assetUrl(relative) {
      if (!relative) return ''
      const clean = String(relative).replace(/^res:\/\//, '').replace(/^\/+/, '')
      return new URL(`api/mod-studio/asset?path=${encodeURIComponent(clean)}`, document.baseURI).href
    }

    const CARD_FRAME_TYPES = ['attack', 'skill', 'power', 'ancient', 'quest', 'default', 'banner', 'ancient-banner', 'card-default', 'power-default']

    function frameTypeFor(type, rarity) {
      if (rarity === 'Ancient') return 'ancient'
      if (rarity === 'Quest' || type === 'Quest') return 'quest'
      if (type === 'Attack') return 'attack'
      if (type === 'Skill' || type === 'Status' || type === 'Curse') return 'skill'
      if (type === 'Power') return 'power'
      return 'default'
    }

    function frameUrl(typeOrFrame, rarity) {
      const frame = CARD_FRAME_TYPES.includes(typeOrFrame) ? typeOrFrame : frameTypeFor(typeOrFrame, rarity)
      return new URL(`api/mod-studio/frame?type=${encodeURIComponent(frame)}`, document.baseURI).href
    }

    function defaultCardArtUrl() {
      return frameUrl('card-default')
    }

    function defaultPowerIconUrl() {
      return frameUrl('power-default')
    }

    function powerIconImage(path, className) {
      return h('img', {
        className: className || '',
        src: path ? assetUrl(path) : defaultPowerIconUrl(),
        alt: '',
        loading: 'lazy',
        onError: (event) => {
          if (path && event.currentTarget.dataset.fallback !== '1') {
            event.currentTarget.dataset.fallback = '1'
            event.currentTarget.src = defaultPowerIconUrl()
          } else {
            event.currentTarget.style.display = 'none'
          }
        },
      })
    }

    function designStorageKey(root) {
      return `mod-studio-design:${root}`
    }

    function readLocalDesign(root) {
      try {
        const parsed = JSON.parse(localStorage.getItem(designStorageKey(root)) || '[]')
        return Array.isArray(parsed) ? parsed : []
      } catch {
        return []
      }
    }

    function writeLocalDesign(root, docs) {
      try {
        localStorage.setItem(designStorageKey(root), JSON.stringify(docs))
      } catch {
        // storage may be unavailable; the Host copy remains authoritative
      }
    }

    function uniqueClassName(base, items, suffix = '') {
      const taken = new Set(items.map((item) => item.className).filter(Boolean))
      let name = base || 'NewEntry'
      if (suffix) name = `${name}${suffix}`
      let index = 2
      while (taken.has(name)) name = `${base}${suffix}${index++}`
      return name
    }

    function isValidClass(name) {
      return /^[A-Za-z_]\w*$/.test(String(name ?? ''))
    }

    function formatTime(value) {
      if (!value) return ''
      try {
        return new Date(value).toLocaleString()
      } catch {
        return String(value)
      }
    }

    function fill(template, values) {
      return String(template).replace(/\{(\w+)\}/g, (_, key) => values[key] ?? '')
    }

    function cleanGameText(value) {
      return String(value || '')
        .replace(/\[img\][^\[]*\[\/img\]/g, '◆')
        .replace(/\{([A-Za-z0-9_-]+):[^}]*\}/g, '{$1}')
        .replace(/\[\/?[a-z_]+(?::[^\]]*)?\]/g, '')
        .replace(/\{([^{}]+)\}/g, '$1')
    }

    const VARIABLE_LABELS = {
      CalculatedHits: '计算命中次数',
      CalculatedDamage: '计算伤害',
      CalculatedBlock: '计算格挡',
      ExtraDamage: '额外伤害',
      Repeat: '重复次数',
      Targets: '目标数',
      TargetStatusCount: '目标状态数',
      StatusCount: '目标状态数',
      EnemyStatusCount: '目标状态数',
      Amount: '层数',
      EnemyStrength: '敌人力量',
      Skills: '技能牌数',
      Attacks: '攻击牌数',
      Powers: '能力牌数',
      SpentBlunt: '已消耗备弹',
      BluntSpent: '已消耗虎标弹',
      BluntFireDamage: '子弹激发伤害',
      BluntFireGiveCount: '子弹激发给予层数',
      AttackCard: '攻击牌',
      SkillCard: '技能牌',
      EnergyNextTurn: '下回合能量',
      TigerBlunt: '虎标弹',
      BackUp: '备弹',
      TemorDamageAccumulate: '震颤伤害累计',
      TemorDamageCalculated: '震颤伤害',
      UpgradeCards: '升级牌数',
      UpgradeTemorBurst: '升级震颤爆发',
      'Upgrade-Cards': '升级牌数',
      'Upgrade-Temor-Burst': '升级震颤爆发',
      Multipy: '倍率',
    }

    let ACTIVE_MEDIA = { energyIconPath: '', starIconPath: '' }
    let ACTIVE_PROJECT_ROOT = null
    const PROJECT_ACTIONS = new Set(['save-drafts', 'sync', 'scan', 'assets', 'clear-project', 'read-doc', 'localize', 'create-enum', 'translate-localization', 'parse-design', 'import-presets', 'preview-generation'])

    // Serialize draft writes and retain the project/revision captured by each caller.
    function createDraftSaveQueue(send) {
      let tail = Promise.resolve()
      return (snapshot) => {
        const pending = tail.catch(() => {}).then(() => send(snapshot))
        tail = pending
        return pending
      }
    }

    function setActiveMedia(project) {
      ACTIVE_PROJECT_ROOT = project?.root || null
      ACTIVE_MEDIA = {
        energyIconPath: project?.energyIconPath || '',
        starIconPath: project?.starIconPath || '',
      }
    }

    function energyIconRich(value) {
      const number = Math.max(0, Math.trunc(Number(value) || 0))
      const path = ACTIVE_MEDIA.energyIconPath
      if (!path) return `[blue]${number}[/blue]点能量`
      const icon = `⟦IMG:${path}⟧`
      return number > 0 && number < 4 ? icon.repeat(number) : `[blue]${number}[/blue]${icon}`
    }

    function starIconRich(value) {
      const number = Math.max(0, Math.trunc(Number(value) || 0))
      const path = ACTIVE_MEDIA.starIconPath
      if (!path) return `[blue]${number}[/blue]点星星`
      const icon = `⟦IMG:${path}⟧`
      return number > 0 && number < 4 ? icon.repeat(number) : `[blue]${number}[/blue]${icon}`
    }

    function resolveConditionClient(value, expression) {
      const match = /^(>=|<=|!=|==|=|>|<)\s*(-?\d+(?:\.\d+)?)$/.exec(String(expression || '').trim())
      if (!match) return false
      const number = Number(value)
      const target = Number(match[2])
      switch (match[1]) {
        case '>': return number > target
        case '<': return number < target
        case '>=': return number >= target
        case '<=': return number <= target
        case '!=': return number !== target
        default: return number === target
      }
    }

    function resolveCondClient(modifier, value) {
      const body = String(modifier || '').replace(/^cond:/i, '')
      const question = body.indexOf('?')
      if (question < 0) return ''
      const branches = body.slice(question + 1)
      const separator = branches.indexOf('|')
      const yes = separator >= 0 ? branches.slice(0, separator) : branches
      const no = separator >= 0 ? branches.slice(separator + 1) : ''
      return resolveConditionClient(value, body.slice(0, question)) ? yes : no
    }

    function humanizeVariable(name) {
      const raw = String(name || '').replace(/^\{|\}$/g, '')
      if (VARIABLE_LABELS[raw]) return VARIABLE_LABELS[raw]
      const base = raw.replace(/Power$/, '').replace(/Var$/, '')
      if (VARIABLE_LABELS[base]) return VARIABLE_LABELS[base]
      return base.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim()
    }

    function collapseDuplicateColors(value) {
      let text = String(value || '')
      for (const color of ['gold', 'blue', 'red', 'green', 'purple', 'orange', 'aqua', 'pink']) {
        const pattern = new RegExp(`\\[${color}\\]\\[${color}\\]([^\\[\\]]*?)\\[\\/${color}\\]\\[\\/${color}\\]`, 'g')
        text = text.replace(pattern, `[${color}]$1[/${color}]`)
      }
      return text
    }

    function cleanRichText(value) {
      return String(value || '')
        .replace(/\[img\]\s*([^\[]*?)\s*\[\/img\]/gi, (match, source) => `⟦IMG:${String(source).trim()}⟧`)
        .replace(/\[(?!\/?(?:gold|blue|red|purple|green|cyan|orange|aqua|pink|diffup|diffdown)\])[a-z_]+(?:[=:][^\]]*)?\]/gi, '')
        .replace(/\{([^{}]+)\}/g, '$1')
    }

    function RichText({ text }) {
      const source = String(text || '')
        .replace(/\[img\]\s*([^\[]*?)\s*\[\/img\]/gi, (match, path) => `⟦IMG:${String(path).trim()}⟧`)
        .replace(/\[(\/?)([a-z_]+)(?:=[^\]]*)?\]/gi, (match, closing, tag) => (
          /^(gold|blue|red|purple|green|cyan|orange|aqua|pink|diffup|diffdown)$/i.test(tag) ? match : ''
        ))
      const output = []
      const imagePattern = /⟦IMG:([^⟧]+)⟧/gi
      let last = 0
      let match
      const renderColored = (chunk) => {
        if (!chunk) return
        const pattern = /\[(\/?)(gold|blue|red|purple|green|cyan|orange|aqua|pink|diffup|diffdown)\]/gi
        const stack = []
        let start = 0
        let colorMatch
        const flush = (until) => {
          if (until <= start) return
          const value = chunk.slice(start, until)
          const color = stack[stack.length - 1]
          output.push(color ? h('span', { key: output.length, className: `ms2-rt-${color}` }, value) : value)
        }
        while ((colorMatch = pattern.exec(chunk)) !== null) {
          flush(colorMatch.index)
          if (colorMatch[1] === '/') stack.pop()
          else stack.push(colorMatch[2].toLowerCase())
          start = pattern.lastIndex
        }
        flush(chunk.length)
      }
      while ((match = imagePattern.exec(source)) !== null) {
        renderColored(source.slice(last, match.index))
        output.push(h('img', {
          key: output.length,
          className: 'ms2-rt-img',
          src: assetUrl(match[1].trim()),
          alt: '',
          onError: (event) => { event.currentTarget.style.display = 'none' },
        }))
        last = imagePattern.lastIndex
      }
      renderColored(source.slice(last))
      return h('span', { className: 'ms2-rich' }, output)
    }

    function rarityLabel(value) {
      return RARITY_LABEL[value] || value || ''
    }

    function typeLabel(value) {
      return TYPE_LABEL[value] || value || ''
    }

    function keywordLibraryIndex(project, keywordDrafts) {
      const index = new Map()
      for (const keyword of project?.keywordLibrary?.keywords || []) {
        index.set(keyword.code, keyword)
        if (keyword.field) index.set(keyword.field, keyword)
        if (keyword.holder && keyword.field) index.set(`${keyword.holder}.${keyword.field}`, keyword)
      }
      for (const keyword of keywordDrafts || []) {
        const field = keyword.fieldName || keyword.className
        if (!field) continue
        const entry = {
          code: field,
          field,
          holder: keyword.className || '',
          label: keyword.label || field,
          description: keyword.description || '',
          position: keyword.position === 'after' ? 'after' : 'before',
          source: 'custom',
          locKey: keyword.locKey || '',
        }
        index.set(field, entry)
        if (keyword.className) index.set(`${keyword.className}.${field}`, entry)
      }
      return index
    }

    function keywordMetaFor(reference, index) {
      const ref = String(reference ?? '')
      const names = ref.split('.').filter(Boolean)
      const name = names[names.length - 1] || ref
      const holder = names.length > 1 ? names[names.length - 2] : ''
      const entry = index?.get(ref) || index?.get(name) || null
      return {
        ref,
        name,
        holder,
        label: entry?.label || KEYWORD_LABELS[name] || humanizeVariable(name),
        description: entry?.description || '',
        position: entry?.position || KEYWORD_POSITION[name] || 'before',
        source: entry?.source || 'custom',
        locKey: entry?.locKey || '',
      }
    }

    function cardKeywordGroups(card, upgraded, index) {
      const base = Array.isArray(card?.keywords) ? card.keywords : []
      const added = Array.isArray(card?.upgradeKeywordsAdded) ? card.upgradeKeywordsAdded : []
      const removed = new Set(Array.isArray(card?.upgradeKeywordsRemoved) ? card.upgradeKeywordsRemoved : [])
      const refs = upgraded ? [...base.filter((ref) => !removed.has(ref)), ...added] : base
      const items = []
      const seen = new Set()
      for (const ref of refs) {
        const meta = keywordMetaFor(ref, index)
        if (!meta.label || seen.has(meta.label)) continue
        seen.add(meta.label)
        let change = null
        if (upgraded && added.includes(ref)) change = 'up'
        else if (!upgraded && removed.has(ref)) change = 'down'
        items.push({ ...meta, change })
      }
      items.sort((left, right) => left.name.toLowerCase().localeCompare(right.name.toLowerCase()))
      return {
        items,
        prefix: items.filter((item) => item.position === 'before'),
        suffix: items.filter((item) => item.position === 'after'),
      }
    }

    function keywordLine(items) {
      return (items || []).map((item) => {
        const color = item.change === 'up' ? 'diffup' : item.change === 'down' ? 'diffdown' : item.position === 'after' ? 'red' : 'gold'
        return `[${color}]${item.label}[/${color}]。`
      }).join('\n')
    }

    function stripKeywordLines(text, groups) {
      const labels = new Set([
        ...(groups?.items || []).map((item) => item.label),
        ...(groups?.prefix || []).map((item) => item.label),
        ...(groups?.suffix || []).map((item) => item.label),
      ])
      if (labels.size === 0 || !text) return text
      return String(text).split('\n').filter((line) => {
        const plain = line.replace(/\[[^\]]*\]/g, '').replace(/[。.\s、,，]/g, '')
        return !labels.has(plain)
      }).join('\n')
    }

    function richAtoms(text) {
      const source = String(text || '')
      const atoms = []
      let index = 0
      while (index < source.length) {
        if (source.startsWith('⟦IMG:', index)) {
          const end = source.indexOf('⟧', index)
          index = end < 0 ? source.length : end + 1
          continue
        }
        if (source[index] === '[') {
          const end = source.indexOf(']', index)
          if (end > index && /^\[\/?[a-z_]+(?::[^\]]*)?\]$/i.test(source.slice(index, end + 1))) {
            index = end + 1
            continue
          }
        }
        const start = index
        if (/\s/.test(source[index])) {
          while (index < source.length && /\s/.test(source[index])) index += 1
        } else if (/[0-9]/.test(source[index])) {
          while (index < source.length && /[0-9.]/.test(source[index])) index += 1
        } else if (/[A-Za-z]/.test(source[index])) {
          while (index < source.length && /[A-Za-z]/.test(source[index])) index += 1
        } else {
          index += 1
        }
        atoms.push({ text: source.slice(start, index), start, end: index })
      }
      return atoms
    }

    function markChangedRuns(text, atoms, changed, className) {
      const runs = []
      for (const atom of atoms) {
        if (!changed.has(atom)) continue
        const last = runs[runs.length - 1]
        if (last && /^(?:\s|\[[^\]]*\])*$/.test(text.slice(last.end, atom.start))) {
          last.end = atom.end
        } else {
          runs.push({ start: atom.start, end: atom.end })
        }
      }
      if (runs.length === 0) return text
      let output = ''
      let cursor = 0
      for (const run of runs) {
        output += text.slice(cursor, run.start)
        output += `[${className}]${text.slice(run.start, run.end)}[/${className}]`
        cursor = run.end
      }
      return output + text.slice(cursor)
    }

    function diffRichText(baseText, upgradedText) {
      const base = String(baseText || '')
      const upgraded = String(upgradedText || '')
      if (!base || !upgraded || base === upgraded) return { base, upgraded }
      if (base.length > 3200 || upgraded.length > 3200) return { base, upgraded }
      const baseAtoms = richAtoms(base).filter((atom) => atom.text.trim() !== '')
      const upgradedAtoms = richAtoms(upgraded).filter((atom) => atom.text.trim() !== '')
      const rows = baseAtoms.length
      const columns = upgradedAtoms.length
      if (rows === 0 || columns === 0) return { base, upgraded }
      const table = Array.from({ length: rows + 1 }, () => new Uint16Array(columns + 1))
      for (let row = rows - 1; row >= 0; row -= 1) {
        for (let column = columns - 1; column >= 0; column -= 1) {
          table[row][column] = baseAtoms[row].text === upgradedAtoms[column].text
            ? table[row + 1][column + 1] + 1
            : Math.max(table[row + 1][column], table[row][column + 1])
        }
      }
      const changedBase = new Set()
      const changedUpgraded = new Set()
      let row = 0
      let column = 0
      while (row < rows && column < columns) {
        if (baseAtoms[row].text === upgradedAtoms[column].text) {
          row += 1
          column += 1
        } else if (table[row + 1][column] >= table[row][column + 1]) {
          changedBase.add(baseAtoms[row])
          row += 1
        } else {
          changedUpgraded.add(upgradedAtoms[column])
          column += 1
        }
      }
      for (; row < rows; row += 1) changedBase.add(baseAtoms[row])
      for (; column < columns; column += 1) changedUpgraded.add(upgradedAtoms[column])
      return {
        base: markChangedRuns(base, baseAtoms, changedBase, 'diffdown'),
        upgraded: markChangedRuns(upgraded, upgradedAtoms, changedUpgraded, 'diffup'),
      }
    }

    function useCardView() {
      const read = () => {
        try {
          const stored = globalThis.localStorage?.getItem(VIEW_STORAGE_KEY)
          return CARD_VIEWS.some(([key]) => key === stored) ? stored : 'large'
        } catch {
          return 'large'
        }
      }
      const [view, setViewState] = useState(read)
      const setView = (next) => {
        setViewState(next)
        try {
          globalThis.localStorage?.setItem(VIEW_STORAGE_KEY, next)
        } catch {
          // storage may be unavailable; keep the in-memory value
        }
      }
      return [view, setView]
    }

    /** Per-preset code generation: saves pending edits, then syncs the studio. */
    function GenerateButton({ t, kind, preset, onGenerate }) {
      const [busy, setBusy] = useState(false)
      const [message, setMessage] = useState(null)
      const run = async (event) => {
        event?.stopPropagation?.()
        if (busy || !preset) return
        setBusy(true)
        setMessage(null)
        try {
          const result = await onGenerate(kind, preset)
          const count = (result?.written || 0) + (result?.updated || 0)
          setMessage(fill(t('preset.generated'), { count }))
        } catch (error) {
          setMessage(error.message)
        } finally {
          setBusy(false)
        }
      }
      return h('span', { className: 'ms2-generate' },
        h('button', {
          type: 'button', className: 'ms2-btn tiny accent', disabled: busy, title: t('preset.generateHint'), onClick: run,
        }, h(Icon, { name: 'code', size: 12 }), busy ? t('preset.generating') : t('preset.generate')),
        message ? h('span', { className: 'ms2-generateMsg', title: message }, message) : null,
      )
    }

    const modalStack = []
    function Modal({ title, onClose, children, wide }) {
      const modalId = useRef({})
      const close = useRef(onClose)
      close.current = onClose
      useEffect(() => {
        const id = modalId.current
        modalStack.push(id)
        const listener = (event) => { if (event.key === 'Escape' && modalStack.at(-1) === id) { event.stopImmediatePropagation(); close.current() } }
        globalThis.addEventListener?.('keydown', listener)
        return () => { const index = modalStack.indexOf(id); if (index >= 0) modalStack.splice(index, 1); globalThis.removeEventListener?.('keydown', listener) }
      }, [])
      return h('div', {
        className: 'ms2-modalBackdrop',
        onMouseDown: (event) => { if (event.target === event.currentTarget) onClose() },
      },
        h('div', { className: `ms2-modal${wide ? ' is-wide' : ''}`, role: 'dialog', 'aria-modal': 'true' },
          h('div', { className: 'ms2-modalHead' },
            h('h3', null, title),
            h('button', { type: 'button', className: 'ms2-iconBtn', onClick: onClose, title: 'ESC' }, h(Icon, { name: 'close', size: 15 })),
          ),
          h('div', { className: 'ms2-modalBody' }, children),
        ),
      )
    }

    function DirectoryBrowser({ t, listDirectory, onClose, onPicked }) {
      const [listing, setListing] = useState(null)
      const [path, setPath] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const scan = useRef(null)
      const load = async (target) => {
        scan.current?.abort()
        const controller = new AbortController()
        scan.current = controller
        setBusy(true)
        setError(null)
        try {
          const result = await listDirectory(target || undefined, controller.signal)
          if (controller.signal.aborted || scan.current !== controller) return
          setListing(result)
          setPath(result.path)
        } catch (err) {
          if (!controller.signal.aborted && scan.current === controller) setError(err.message)
        } finally {
          if (!controller.signal.aborted && scan.current === controller) setBusy(false)
        }
      }
      useEffect(() => { load(); return () => scan.current?.abort() }, [])
      return h(Modal, { title: t('directory.title'), onClose },
        h('form', { className: 'ms2-actionsRow', onSubmit: (event) => { event.preventDefault(); load(path) } },
          h('input', { className: 'ms2-input', value: path, 'aria-label': t('source.path'), placeholder: t('source.pathPlaceholder'), onChange: (event) => setPath(event.target.value) }),
          h('button', { className: 'ms2-btn', type: 'submit' }, t('source.browse'))),
        h('nav', { className: 'ms2-actionsRow', 'aria-label': t('source.path') },
          (listing?.crumbs || []).map((entry) => h('button', { type: 'button', className: 'ms2-btn tiny', key: entry.path, onClick: () => load(entry.path) }, entry.name))),
        busy ? h('p', { role: 'status' }, t('common.loading')) : null,
        error ? h('div', { role: 'alert' }, error, h('button', { type: 'button', className: 'ms2-btn', onClick: () => load(path) }, t('common.retry'))) : null,
        h('div', { style: { maxHeight: '45vh', overflowY: 'auto' } },
          !busy && !error ? (listing?.entries || []).map((entry) => h('button', { type: 'button', className: 'ms2-sourceRow', key: entry.path, onClick: () => load(entry.path) }, h(Icon, { name: 'folder', size: 15 }), entry.name)) : null,
          !busy && !error && listing?.entries?.length === 0 ? h('p', null, t('source.empty')) : null),
        listing?.truncated ? h('p', { className: 'ms2-hint' }, t('directory.truncated')) : null,
        h('div', { className: 'ms2-actionsRow' },
          h('button', { type: 'button', className: 'ms2-btn', onClick: onClose }, t('sync.cancel')),
          h('button', { type: 'button', className: 'ms2-btn accent', disabled: busy || Boolean(error) || !listing || path !== listing.path, onClick: () => onPicked(listing.path) }, t('directory.select'))))
    }

    // One promise per request; cancellation never falls through to another picker.
    function StudioDirectoryPanel(props) {
      const [browsing, setBrowsing] = useState(false)
      const pending = useRef(null)
      const alive = useRef(true)
      const settle = (value) => { const request = pending.current; pending.current = null; setBrowsing(false); request?.resolve(value) }
      useEffect(() => {
        alive.current = true
        return () => { alive.current = false; pending.current?.resolve(null); pending.current = null }
      }, [])
      const pickDirectory = () => {
        if (pending.current) return pending.current.promise
        let resolve, reject
        const promise = new Promise((a, b) => { resolve = a; reject = b })
        const request = { promise, resolve, reject }
        pending.current = request
        ;(async () => {
          try {
            const kind = await props.directoryKind()
            if (!alive.current || pending.current !== request) return
            if (kind === 'browse') { setBrowsing(true); return }
            if (kind !== 'native') throw new Error(props.t('source.pickUnavailable'))
            const path = await props.pickNativeDirectory()
            if (alive.current && pending.current === request) settle(path)
          } catch (err) {
            if (pending.current === request) { pending.current = null; request.reject(err) }
          }
        })()
        return promise
      }
      return h(React.Fragment, null,
        h(ModStudioPanel, { ...props, pickDirectory }),
        browsing ? h('section', { className: 'ms2-root', style: { position: 'fixed', inset: 0, zIndex: 10000 } }, h('style', null, STYLES), h(DirectoryBrowser, { t: props.t, listDirectory: props.listDirectory, onClose: () => settle(null), onPicked: settle })) : null)
    }

    function EnumModal({ t, onClose, onCreated }) {
      const [name, setName] = useState('NewEnum')
      const [fields, setFields] = useState([{ uid: uid(), name: 'First', value: '' }])
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const updateField = (index, patch) => setFields((current) => current.map((field, fieldIndex) => fieldIndex === index ? { ...field, ...patch } : field))
      const addField = () => setFields((current) => [...current, { uid: uid(), name: '', value: '' }])
      const removeField = (index) => setFields((current) => current.filter((_, fieldIndex) => fieldIndex !== index))
      const save = async () => {
        if (!isValidClass(name)) { setError(t('card.invalidClass')); return }
        if (fields.length === 0) { setError(t('enum.needField')); return }
        setBusy(true)
        setError(null)
        try {
          const result = await api('create-enum', { name, fields: fields.map((field) => ({ name: field.name, value: field.value })) })
          onCreated?.(result)
          onClose()
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      }
      return h(Modal, { title: t('quick.enum'), onClose, wide: true },
        h('div', { className: 'ms2-form' },
          h('div', { className: 'ms2-fields' },
            h(FieldRow, { label: t('enum.name') }, h(TextInput, { value: name, onChange: (event) => setName(event.target.value), placeholder: 'MyEnum' })),
          ),
          h('div', { className: 'ms2-sectionTitle' }, t('enum.fields')),
          h('div', { className: 'ms2-enumFields' }, fields.map((field, index) => h('div', { key: field.uid, className: 'ms2-enumRow' },
            h(TextInput, { value: field.name, placeholder: t('enum.fieldName'), onChange: (event) => updateField(index, { name: event.target.value }) }),
            h(TextInput, { value: field.value, placeholder: t('enum.fieldValue'), onChange: (event) => updateField(index, { value: event.target.value }) }),
            h('button', { type: 'button', className: 'ms2-iconBtn danger', title: t('collection.delete'), disabled: fields.length <= 1, onClick: () => removeField(index) }, h(Icon, { name: 'trash', size: 13 })),
          ))),
          h('div', { className: 'ms2-actionsRow' },
            h('button', { type: 'button', className: 'ms2-btn tiny', onClick: addField }, h(Icon, { name: 'plus', size: 12 }), t('enum.addField')),
          ),
          h('p', { className: 'ms2-hint' }, t('enum.hint')),
          error ? h('p', { className: 'ms2-errorText' }, error) : null,
          h('div', { className: 'ms2-formActions' },
            h('button', { type: 'button', className: 'ms2-btn', onClick: onClose, disabled: busy }, t('common.cancel')),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: save, disabled: busy || !isValidClass(name) }, h(Icon, { name: 'save', size: 14 }), t('quick.enum')),
          ),
        ),
      )
    }

    function NewProjectModal({ t, onClose, pickDirectory, onCreated }) {
      const [form, setForm] = useState({
        name: 'My Mod', modId: 'MyMod', namespace: 'MyMod', folderName: '',
        author: '', description: '', version: '0.1.0',
        parentDir: '', gameInstall: '', library: 'base',
        gameVersion: '', dependencies: '',
        createSolution: true, createGitIgnore: true,
      })
      const [defaults, setDefaults] = useState(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const set = (patch) => setForm((current) => ({ ...current, ...patch }))
      const versionLabel = (entry) => {
        const channel = entry.channel === 'beta' ? t('project.versionBeta') : entry.channel === 'stable' ? t('project.versionStable') : t('project.versionPast')
        return `${entry.version} · ${channel}${entry.installed ? ` · ${t('project.versionInstalled')}` : ''}`
      }
      const chooseLibrary = (library) => {
        setForm((current) => {
          const versions = defaults?.versions || []
          const preferred = library === 'base'
            ? (defaults?.betaVersion || versions[0]?.version || '')
            : library === 'none'
              ? (defaults?.installedVersion || versions[0]?.version || '')
              : (current.gameVersion || defaults?.installedVersion || versions[0]?.version || '')
          return { ...current, library, gameVersion: preferred }
        })
      }
      useEffect(() => {
        let cancelled = false
        api('project-defaults').then((result) => {
          if (cancelled) return
          setDefaults(result)
          setForm((current) => {
            const versions = result.versions || []
            const originalLibrary = current.library
            const preferred = originalLibrary === 'base'
              ? (result.betaVersion || versions[0]?.version || '')
              : (result.installedVersion || versions[0]?.version || '')
            return {
              ...current,
              parentDir: current.parentDir || result.defaultParent || '',
              gameInstall: current.gameInstall || result.gameInstall || '',
              author: current.author || result.defaultAuthor || '',
              gameVersion: current.gameVersion || preferred,
            }
          })
        }).catch((err) => { if (!cancelled) setError(err.message) })
        return () => { cancelled = true }
      }, [])
      const chooseParent = async () => {
        try {
          const picked = await pickDirectory()
          if (picked) set({ parentDir: picked })
        } catch (err) {
          setError(err.message)
        }
      }
      const create = async () => {
        setBusy(true)
        setError(null)
        try {
          const result = await api('create-project', {
            ...form,
            dependencies: String(form.dependencies || '').split(/[,，\s]+/).map((id) => id.trim()).filter(Boolean),
            folderName: form.folderName.trim() || form.modId,
            name: form.name.trim() || form.modId,
            namespace: form.namespace.trim() || form.modId,
            openAfterCreate: true,
          })
          onCreated?.(result)
          onClose?.()
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      }
      const validModId = /^[A-Za-z_][A-Za-z0-9_]*$/.test(form.modId.trim())
      const validNamespace = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test((form.namespace || form.modId).trim())
      const versionChoices = form.library === 'ritsu'
        ? (defaults?.versions || [])
        : form.library === 'base'
          ? (defaults?.versions || []).filter((entry) => entry.version === defaults?.betaVersion)
          : (defaults?.versions || []).filter((entry) => entry.version === defaults?.installedVersion)
      const canCreate = validModId && validNamespace && form.parentDir.trim() && (form.library === 'none' || form.gameVersion) && !busy
      const versionHint = form.library === 'base'
        ? t('project.versionHintBase')
        : form.library === 'ritsu' ? t('project.versionHintRitsu') : t('project.versionHintNone')
      return h(Modal, { title: t('project.newTitle'), onClose, wide: true },
        h('div', { className: 'ms2-form' },
          h('div', { className: 'ms2-projectWizardIntro' },
            h('strong', null, h(Icon, { name: 'wand', size: 15 }), t('project.newIntro')),
            h('span', { className: 'ms2-pill' }, `Godot ${defaults?.godotVersion || '4.5.1'} Mono`),
          ),
          h('div', { className: 'ms2-fields' },
            h(FieldRow, { label: t('project.name') }, h(TextInput, { value: form.name, placeholder: 'My Mod', onChange: (event) => set({ name: event.target.value }) })),
            h(FieldRow, { label: t('project.modId') }, h(TextInput, { value: form.modId, placeholder: 'MyMod', onChange: (event) => {
              const modId = event.target.value
              set({ modId, ...(form.namespace === form.modId ? { namespace: modId } : {}) })
            } })),
            h(FieldRow, { label: t('project.namespace') }, h(TextInput, { value: form.namespace, placeholder: 'MyMod', onChange: (event) => set({ namespace: event.target.value }) })),
            h(FieldRow, { label: t('project.folder') }, h(TextInput, { value: form.folderName, placeholder: form.modId || 'MyMod', onChange: (event) => set({ folderName: event.target.value }) })),
            h(FieldRow, { label: t('project.author') }, h(TextInput, { value: form.author, placeholder: t('project.authorPlaceholder'), onChange: (event) => set({ author: event.target.value }) })),
            h(FieldRow, { label: t('project.version') }, h(TextInput, { value: form.version, placeholder: '0.1.0', onChange: (event) => set({ version: event.target.value }) })),
            h(FieldRow, { label: t('project.parentDir'), full: true }, h('div', { className: 'ms2-inputRow' },
              h('input', { className: 'ms2-input', value: form.parentDir, placeholder: 'C:\\Users\\you\\Documents', onChange: (event) => set({ parentDir: event.target.value }) }),
              h('button', { type: 'button', className: 'ms2-btn tiny', onClick: chooseParent, disabled: busy }, h(Icon, { name: 'folder', size: 13 }), t('project.chooseParent')),
            )),
            h(FieldRow, { label: t('project.gameInstall'), full: true }, h('input', { className: 'ms2-input', value: form.gameInstall, placeholder: defaults?.gameInstall || '…\\Slay the Spire 2', onChange: (event) => set({ gameInstall: event.target.value }) })),
            h(FieldRow, { label: t('project.library') }, h(SelectInput, {
              value: form.library,
              options: ['base', 'ritsu', 'none'],
              labels: { base: t('project.libraryBase'), ritsu: t('project.libraryRitsu'), none: t('project.libraryNone') },
              onChange: (event) => chooseLibrary(event.target.value),
            })),
            h(FieldRow, { label: t('project.gameVersion') }, h(SelectInput, {
              value: form.gameVersion || versionChoices[0]?.version || '',
              options: versionChoices.map((entry) => entry.version),
              labels: Object.fromEntries(versionChoices.map((entry) => [entry.version, versionLabel(entry)])),
              disabled: form.library !== 'ritsu' || busy,
              onChange: (event) => set({ gameVersion: event.target.value }),
            })),
            h('p', { className: 'ms2-hint ms2-full' }, versionHint),
            h(FieldRow, { label: t('project.dependencies'), full: true }, h(TextInput, { value: form.dependencies, placeholder: 'BaseLib, STS2-RitsuLib', onChange: (event) => set({ dependencies: event.target.value }) })),
            h('p', { className: 'ms2-hint ms2-full' }, t('project.dependenciesHint')),
            h(FieldRow, { label: t('project.description') }, h(TextInput, { value: form.description, placeholder: t('project.descriptionPlaceholder'), onChange: (event) => set({ description: event.target.value }) })),
          ),
          h('div', { className: 'ms2-actionsRow' },
            h(Check, { label: t('project.createSolution'), checked: form.createSolution, onChange: (value) => set({ createSolution: value }) }),
            h(Check, { label: t('project.createGitIgnore'), checked: form.createGitIgnore, onChange: (value) => set({ createGitIgnore: value }) }),
          ),
          h('p', { className: 'ms2-hint' }, t('project.newHint')),
          h('p', { className: 'ms2-hint' }, `${t('project.target')}: ${form.parentDir || '…'}\\${form.folderName.trim() || form.modId || 'MyMod'}`),
          error ? h('p', { className: 'ms2-errorText' }, error) : null,
          h('div', { className: 'ms2-modalActions' },
            h('button', { type: 'button', className: 'ms2-btn', onClick: onClose, disabled: busy }, t('common.cancel')),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: create, disabled: !canCreate }, busy ? t('project.creating') : t('project.create')),
          ),
        ),
      )
    }

    function powerMeta(name) {
      const raw = String(name || '')
      const base = raw.endsWith('Power') ? raw.slice(0, -5) : raw
      return POWER_META[raw] || POWER_META[base] || { label: base, mode: 'buff' }
    }

    function cnTimes(value) {
      const number = Number(value) || 1
      if (number === 2) return '两'
      if (number === 3) return '三'
      return String(number)
    }

    function cardPowerText(power, cardTarget) {
      const name = String(power?.name || '').replace(/[^A-Za-z0-9_]/g, '')
      if (!name) return ''
      const meta = powerMeta(name)
      const key = `${name.endsWith('Power') ? name : `${name}Power`}:diff()`
      const amount = `{${key}}`
      const label = meta.label
      const target = powerTargetForDescription(power, cardTarget)
      const targetText = TARGET_ZH[target] || '目标'
      if (meta.mode === 'debuff') {
        const prefix = target === 'Self' ? '给予自身' : `给予${targetText}`
        return `${prefix}${amount}层[gold]${label}[/gold]。`
      }
      if (target === 'Self' || target === 'None') return `获得${amount}点[gold]${label}[/gold]。`
      return `使${targetText}获得${amount}点[gold]${label}[/gold]。`
    }

    function generateCardDescription(card) {
      const lines = []
      const attack = card.hasAttack === true
      const hits = Math.max(1, Number(card.hits) || 1)
      if (attack && Number(card.damage) >= 0) {
        const target = targetPrefixForDescription(card.target)
        const times = hits > 1 ? `${cnTimes(hits)}次` : ''
        lines.push(`${target}造成{Damage:diff()}点伤害${times}。`)
      }
      if (card.hasBlock === true) {
        const blockTarget = card.target === 'AllAllies' ? '使所有友方单位获得' : card.target === 'AnyAlly' ? '使一名友方单位获得' : card.target === 'AnyPlayer' ? '使一名玩家获得' : '获得'
        lines.push(`${blockTarget}{Block:diff()}点[gold]格挡[/gold]。`)
      }
      if (Number(card.draw) > 0) lines.push('抽{Cards:diff()}张牌。')
      if (Number(card.energy) > 0) lines.push('获得{Energy:energyIcons()}。')
      const mergedPowers = new Map()
      for (const power of card.powers || []) {
        const name = String(power?.name || '').replace(/[^A-Za-z0-9_]/g, '')
        if (!name) continue
        const previous = mergedPowers.get(name)
        mergedPowers.set(name, {
          ...power,
          name,
          amount: (Number(previous?.amount) || 0) + (Number(power.amount) || 0),
          upgrade: (Number(previous?.upgrade) || 0) + (Number(power.upgrade) || 0),
          target: previous?.target || power.target,
        })
      }
      for (const power of mergedPowers.values()) {
        if (Number(power.amount) > 0) {
          const text = cardPowerText(power, card.target)
          if (text) lines.push(text)
        }
      }
      if (card.customText) {
        for (const line of String(card.customText).split('\n')) {
          if (line.trim()) lines.push(line.trim())
        }
      }
      return lines.join('\n')
    }

    function generatePotionDescription(potion) {
      const lines = []
      if (Number(potion.cards) > 0) lines.push('抽[blue]{Cards:diff()}[/blue]张牌。')
      if (Number(potion.energy) > 0) lines.push('获得{Energy:energyIcons()}。')
      if (Number(potion.heal) > 0) lines.push('回复[blue]{Heal:diff()}[/blue]点生命。')
      return lines.join('\n')
    }

    function generateEnchantmentDescription(enchantment) {
      return String(enchantment.extraText || enchantment.description || '')
    }

    function generateRelicDescription(relic) {
      const value = Math.max(1, Number(relic.value) || 1)
      const powerName = String(relic.powerName || '').replace(/[^A-Za-z0-9_]/g, '')
      const powerKey = powerName && !powerName.endsWith('Power') ? `${powerName}Power` : powerName
      const powerLabel = powerMeta(powerName).label
      switch (relic.effect) {
        case 'draw': return '每回合开始时，抽[blue]{Cards}[/blue]张牌。'
        case 'energy': return '每回合开始时，获得{Energy:energyIcons()}。'
        case 'block': return '每回合开始时，获得[blue]{Block}[/blue]点[gold]格挡[/gold]。'
        case 'heal': return '战斗结束后，回复[blue]{Heal}[/blue]点生命。'
        case 'maxhp': return '拾取时，最大生命值增加[blue]{MaxHp}[/blue]点。'
        case 'gold': return '拾取时，获得[blue]{Gold}[/blue]枚金币。'
        case 'power': return `每回合开始时，获得[blue]{${powerKey || 'Power'}}[/blue]点[gold]${powerLabel || '状态'}[/gold]。`
        default: return ''
      }
    }

    function resolveLocalConditional(raw, marker, upgraded) {
      let text = String(raw || '')
      for (let guard = 0; guard < 16; guard += 1) {
        const start = text.indexOf(marker)
        if (start < 0) break
        let depth = 0
        let end = -1
        let separator = -1
        for (let index = start; index < text.length; index += 1) {
          const character = text[index]
          if (character === '{') depth += 1
          else if (character === '}') {
            depth -= 1
            if (depth === 0) { end = index; break }
          } else if (character === '|' && depth === 1 && separator < 0) separator = index
        }
        if (end < 0) break
        const upgradedBranch = text.slice(start + marker.length, separator >= 0 ? separator : end)
        const baseBranch = separator >= 0 ? text.slice(separator + 1, end) : ''
        text = text.slice(0, start) + (upgraded ? upgradedBranch : baseBranch) + text.slice(end + 1)
      }
      return text
    }

    function draftVarValue(card, name, upgraded) {
      const dynamic = (card.dynamicVars || []).find((entry) => entry.name === name || entry.key === name || entry.className === name)
      if (dynamic) return Number(dynamic.value) + (upgraded ? Number(dynamic.upgrade) || 0 : 0)
      const map = {
        Damage: Number(card.damage) + (upgraded ? Number(card.upgradeDamage) || 0 : 0),
        Block: Number(card.block) + (upgraded ? Number(card.upgradeBlock) || 0 : 0),
        Cards: Number(card.draw ?? card.cards) + (upgraded ? Number(card.upgradeDraw) || 0 : 0),
        Energy: Number(card.energy) + (upgraded ? Number(card.upgradeEnergy) || 0 : 0),
        Heal: Number(card.heal),
        Amount: Number(card.amount) > 0 ? card.amount : 1,
      }
      if (Object.hasOwn(map, name)) return map[name]
      const power = (card.powers || []).find((entry) => entry.name === name || `${entry.name}Power` === name || entry.name === name.replace(/Power$/, ''))
      if (power) return Number(power.amount) + (upgraded ? Number(power.upgrade) || 0 : 0)
      return null
    }

    function resolveDraftText(raw, card, upgraded, rich = false) {
      let text = String(raw || '')
      text = resolveLocalConditional(text, '{IfUpgraded:show:', upgraded)
      text = resolveLocalConditional(text, '{InCombat:', false)
      const paint = (value) => rich ? `[blue]${value}[/blue]` : String(value)
      text = text.replace(/\{([A-Za-z0-9_-]+)(?::([^{}]*))?\}/g, (match, name, format) => {
        const modifier = String(format || '')
        if (name === 'singleStarIcon') return rich ? starIconRich(1) : '1点星星'
        if (name === 'energyPrefix') {
          const count = Number.parseInt(/energyIcons\((\d+)\)/i.exec(modifier)?.[1] ?? '1', 10)
          return rich ? energyIconRich(count) : `${count}点能量`
        }
        const value = draftVarValue(card, name, upgraded)
        if (value === null) {
          const fuzzy = humanizeVariable(name)
          return rich ? `[gold]${fuzzy}[/gold]` : fuzzy
        }
        if (/^cond:/i.test(modifier)) return resolveCondClient(modifier, value)
        if (/^abs/i.test(modifier)) return paint(Math.abs(value))
        if (/percentMore/i.test(modifier)) return paint(Math.round((value - 1) * 100))
        if (/percentLess/i.test(modifier)) return paint(Math.round((1 - value) * 100))
        if (/energyIcons/i.test(modifier)) return rich ? energyIconRich(value) : `${value}点能量`
        if (/starIcons/i.test(modifier)) return rich ? starIconRich(value) : `${value}点星星`
        if (/inverseDiff/i.test(modifier)) return paint(-value)
        return paint(value)
      })
      return collapseDuplicateColors(rich ? cleanRichText(text) : cleanGameText(text))
    }

    function plainCardText(card, upgraded) {
      if (String(card.uid || '').startsWith('impl:') && (card.descriptionPlain || card.descriptionUpgraded)) {
        return (upgraded ? card.descriptionUpgraded : card.descriptionPlain) || ''
      }
      const raw = card.descriptionManual ? card.description : generateCardDescription(card)
      return resolveDraftText(raw, card, upgraded, false)
    }

    function richCardText(card, upgraded) {
      if (String(card.uid || '').startsWith('impl:') && (card.descriptionRich || card.descriptionUpgradedRich)) {
        return (upgraded ? card.descriptionUpgradedRich : card.descriptionRich) || ''
      }
      const raw = card.descriptionManual ? card.description : generateCardDescription(card)
      return resolveDraftText(raw, card, upgraded, true)
    }

    function plainRelicText(relic) {
      if (String(relic.uid || '').startsWith('impl:') && relic.descriptionPlain) return relic.descriptionPlain
      const raw = relic.descriptionManual ? relic.description : generateRelicDescription(relic)
      let text = String(raw || '')
      const value = Math.max(1, Number(relic.value) || 1)
      const powerName = String(relic.powerName || '').replace(/[^A-Za-z0-9_]/g, '')
      const powerKey = powerName && !powerName.endsWith('Power') ? `${powerName}Power` : powerName
      text = text
        .replace(/\{Cards\}/g, String(value))
        .replace(/\{Block\}/g, String(value))
        .replace(/\{Heal\}/g, String(value))
        .replace(/\{MaxHp\}/g, String(value))
        .replace(/\{Gold\}/g, String(value))
        .replace(/\{Energy:energyIcons\(\)\}/g, `${value}点能量`)
        .replace(new RegExp(`\\{${powerKey || 'Power'}\\}`, 'g'), String(value))
      return cleanGameText(text)
    }

    function richRelicText(relic) {
      if (String(relic.uid || '').startsWith('impl:') && relic.descriptionRich) return relic.descriptionRich
      const raw = relic.descriptionManual ? relic.description : generateRelicDescription(relic)
      const value = Math.max(1, Number(relic.value) || 1)
      const powerName = String(relic.powerName || '').replace(/[^A-Za-z0-9_]/g, '')
      const powerKey = powerName && !powerName.endsWith('Power') ? `${powerName}Power` : powerName
      let text = String(raw || '')
        .replace(/\{Cards\}/g, `[blue]${value}[/blue]`)
        .replace(/\{Block\}/g, `[blue]${value}[/blue]`)
        .replace(/\{Heal\}/g, `[blue]${value}[/blue]`)
        .replace(/\{MaxHp\}/g, `[blue]${value}[/blue]`)
        .replace(/\{Gold\}/g, `[blue]${value}[/blue]`)
        .replace(/\{Energy:energyIcons\(\)\}/g, `[blue]${value}[/blue]点能量`)
        .replace(new RegExp(`\\{${powerKey || 'Power'}\\}`, 'g'), `[blue]${value}[/blue]`)
      return cleanRichText(text)
    }

    function plainPowerText(power, smart) {
      const isImpl = String(power.uid || '').startsWith('impl:')
      if (isImpl && !smart && power.descriptionPlain) return power.descriptionPlain
      if (isImpl && smart && power.smartDescriptionPlain) return power.smartDescriptionPlain
      const raw = smart ? power.smartDescription : power.description
      const amount = Number(power.amount) > 0 ? power.amount : 'X'
      return cleanGameText(String(raw || '').replace(/\{Amount\}/g, String(amount)))
    }

    function richPowerText(power, smart) {
      const isImpl = String(power.uid || '').startsWith('impl:')
      if (isImpl && !smart && power.descriptionRich) return power.descriptionRich
      if (isImpl && smart && power.smartDescriptionRich) return power.smartDescriptionRich
      const raw = smart ? power.smartDescription : power.description
      const amount = Number(power.amount) > 0 ? power.amount : 'X'
      return cleanRichText(String(raw || '').replace(/\{Amount\}/g, `[blue]${amount}[/blue]`))
    }

    const SEMANTIC_ACTIONS = ['damage', 'block', 'draw', 'energy', 'stars', 'power', 'heal', 'maxhp', 'gold', 'losehp', 'forge', 'summon']
    const SEMANTIC_ACTION_LABELS = {
      damage: '伤害', block: '格挡', draw: '抽牌', energy: '能量', stars: '星星', power: '状态',
      heal: '治疗', maxhp: '最大生命', gold: '金币', losehp: '失去生命', forge: '铸造', summon: '召唤',
    }
    const SEMANTIC_TARGETS = ['AnyEnemy', 'AllEnemies', 'RandomEnemy', 'AnyAlly', 'AllAllies', 'AnyPlayer', 'Self', 'None', 'TargetedNoCreature', 'Osty']

    function semanticEffectsToText(effects) {
      return (Array.isArray(effects) ? effects : []).map((effect) => {
        const parts = [effect.action, effect.amount]
        if (effect.power) parts.push(String(effect.power).replace(/Power$/, ''))
        if (effect.times) parts.push(`x${effect.times}`)
        if (effect.target) parts.push(effect.target)
        return parts.join(' ')
      }).join('\n')
    }

    function parseSemanticEffectText(text) {
      const effects = []
      for (const line of String(text || '').split('\n')) {
        const clean = line.trim()
        if (!clean || clean.startsWith('#')) continue
        const parts = clean.split(/\s+/)
        const action = String(parts[0] || '').toLowerCase()
        if (!SEMANTIC_ACTIONS.includes(action)) continue
        const amount = Math.max(0, Number(parts[1]) || 0)
        if (amount <= 0) continue
        let cursor = 2
        let power = ''
        if (action === 'power' && parts[cursor] && !/^x\d+$/i.test(parts[cursor]) && !SEMANTIC_TARGETS.includes(parts[cursor])) {
          power = parts[cursor].replace(/Power$/, '')
          cursor += 1
        }
        let times = 0
        let target = ''
        for (; cursor < parts.length; cursor += 1) {
          const part = parts[cursor]
          if (/^x\d+$/i.test(part)) times = Math.max(1, Number(part.slice(1)) || 1)
          else if (SEMANTIC_TARGETS.includes(part)) target = part
        }
        const effect = { action, amount }
        if (power) effect.power = `${power.replace(/Power$/, '')}Power`
        if (times > 1) effect.times = times
        effect.target = target || (action === 'damage' || action === 'power' ? 'AnyEnemy' : 'Self')
        effects.push(effect)
      }
      return effects
    }

    function normalizeCard(item) {
      const card = {
        ...newCard(), ...item,
        powers: Array.isArray(item.powers) ? item.powers : [],
        keywords: Array.isArray(item.keywords) ? item.keywords : [],
        upgradeKeywordsAdded: Array.isArray(item.upgradeKeywordsAdded) ? item.upgradeKeywordsAdded : [],
        upgradeKeywordsRemoved: Array.isArray(item.upgradeKeywordsRemoved) ? item.upgradeKeywordsRemoved : [],
        dynamicVars: Array.isArray(item.dynamicVars) ? item.dynamicVars : [],
        hoverTips: Array.isArray(item.hoverTips) ? item.hoverTips : [],
        semanticEffects: Array.isArray(item.semanticEffects) ? item.semanticEffects : [],
        descriptionManual: item.descriptionManual === true,
      }
      delete card.descriptionPlain
      delete card.descriptionUpgraded
      if (card.rarity === 'Special') card.rarity = 'Event'
      return card
    }

    function newCard() {
      return {
        uid: uid(), enabled: true, className: 'NewCard', title: '新卡牌', description: '', descriptionManual: false,
        cost: 1, costUpgrade: 0, costX: false, type: 'Attack', rarity: 'Common', target: 'AnyEnemy', pool: '',
        hasAttack: true, damage: 6, hits: 1, upgradeDamage: 3,
        hasBlock: false, block: 0, upgradeBlock: 0,
        draw: 0, upgradeDraw: 0, energy: 0, upgradeEnergy: 0,
        powers: [], keywords: [], upgradeKeywordsAdded: [], upgradeKeywordsRemoved: [], dynamicVars: [], hoverTips: [], semanticEffects: [],
        customText: '', portrait: '', frame: '', starter: false, starterCount: 1,
      }
    }

    function newRelic() {
      return {
        uid: uid(), enabled: true, className: 'NewRelic', title: '新遗物', description: '', descriptionManual: false,
        flavor: '', rarity: 'Common', pool: '', starter: false, shop: true,
        effect: 'draw', value: 1, powerName: '', timing: 'turn-start', hoverTips: [], dynamicVars: [], semanticEffects: [],
        icon: '', iconOutline: '', bigIcon: '',
      }
    }

    function newPower() {
      return {
        uid: uid(), enabled: true, className: 'NewPower', title: '新状态', description: '', smartDescription: '', remoteDescription: '',
        powerType: 'Buff', stackType: 'Counter', instanceType: 'None', icon: '', bigIcon: '',
      }
    }

    function normalizeEventDraft(event) {
      const source = Array.isArray(event?.stages) && event.stages.length > 0 ? event.stages : [
        {
          id: 'INITIAL', title: '初始页', description: event?.description || '',
          backgroundImage: event?.backgroundImage || '', backgroundScene: event?.backgroundScene || '',
          options: [{ id: 'LEAVE', title: '离开', description: '', target: 'END' }],
        },
        { id: 'END', title: '结束阶段', description: '', backgroundImage: '', backgroundScene: '', terminal: true, options: [] },
      ]
      const usedPages = new Set()
      let stages = source.map((stage, index) => {
        let id = String(stage?.id || (index === 0 ? 'INITIAL' : `PAGE_${index + 1}`)).toUpperCase().replace(/[^A-Z0-9_]/g, '_') || `PAGE_${index + 1}`
        if (index === 0 || id === 'START') id = 'INITIAL'
        if (/^\d/.test(id)) id = `PAGE_${id}`
        let unique = id
        let n = 2
        while (usedPages.has(unique)) unique = `${id}_${n++}`
        usedPages.add(unique)
        const terminal = index > 0 && (stage?.terminal === true || unique === 'END')
        const usedOptions = new Set()
        const options = terminal ? [] : (Array.isArray(stage?.options) ? stage.options : []).map((option, optionIndex) => {
          let optionId = String(option?.id || `OPTION_${optionIndex + 1}`).toUpperCase().replace(/[^A-Z0-9_]/g, '_') || `OPTION_${optionIndex + 1}`
          let uniqueOption = optionId
          let optionN = 2
          while (usedOptions.has(uniqueOption)) uniqueOption = `${optionId}_${optionN++}`
          usedOptions.add(uniqueOption)
          let target = String(option?.target || 'END').toUpperCase().replace(/[^A-Z0-9_]/g, '_') || 'END'
          if (target === 'START') target = 'INITIAL'
          return {
            uid: option?.uid || `${unique}-${uniqueOption}`,
            id: uniqueOption,
            title: option?.title || option?.label || uniqueOption,
            description: option?.description || '',
            target,
          }
        })
        return {
          uid: stage?.uid || unique,
          id: unique,
          title: stage?.title || (unique === 'INITIAL' ? '初始页' : unique === 'END' ? '结束阶段' : unique),
          description: stage?.description || '',
          backgroundImage: stage?.backgroundImage || '',
          backgroundScene: stage?.backgroundScene || '',
          terminal,
          options,
        }
      })
      if (!stages.some((stage) => stage.terminal)) {
        let endId = 'END'
        let n = 2
        while (stages.some((stage) => stage.id === endId)) endId = `END_${n++}`
        stages.push({ uid: uid(), id: endId, title: '结束阶段', description: '', backgroundImage: '', backgroundScene: '', terminal: true, options: [] })
      }
      const initial = stages.find((stage) => stage.id === 'INITIAL') || stages[0]
      initial.id = 'INITIAL'
      initial.terminal = false
      if (initial.options.length === 0) {
        initial.options = [{ uid: uid(), id: 'LEAVE', title: '离开', description: '', target: stages.find((stage) => stage.terminal)?.id || 'END' }]
      }
      stages = [initial, ...stages.filter((stage) => stage !== initial && !stage.terminal), ...stages.filter((stage) => stage !== initial && stage.terminal)]
      const terminalIds = new Set(stages.filter((stage) => stage.terminal).map((stage) => stage.id))
      for (const stage of stages) {
        for (const option of stage.options) {
          if (option.target === 'END' && !terminalIds.has('END')) option.target = [...terminalIds][0] || option.target
          if (!stages.some((entry) => entry.id === option.target)) option.target = [...terminalIds][0] || option.target
        }
      }
      return {
        ...event,
        stages,
        backgroundMode: event?.backgroundMode === 'scene' ? 'scene' : 'image',
        backgroundImage: event?.backgroundImage || initial.backgroundImage || '',
        backgroundScene: event?.backgroundScene || initial.backgroundScene || '',
        layoutScene: event?.layoutScene || '',
        description: event?.description || initial.description || '',
      }
    }

    function newSimple(kind) {
      const base = { uid: uid(), enabled: true, descriptionManual: false }
      if (kind === 'potions') return { ...base, className: 'NewPotion', title: '新药水', description: '', rarity: 'Common', target: 'Self', usage: 'CombatOnly', cards: 0, energy: 0, heal: 0, semanticEffects: [], icon: '', outline: '' }
      if (kind === 'events') return {
        ...base, descriptionManual: true, className: 'NewEvent', title: '新事件', description: '', act: 'Glory',
        backgroundMode: 'image', backgroundImage: '', backgroundScene: '', layoutScene: '',
        stages: [{
          uid: uid(), id: 'INITIAL', title: '初始页', description: '', backgroundImage: '', backgroundScene: '', terminal: false,
          options: [{ uid: uid(), id: 'LEAVE', title: '离开', description: '', target: 'END' }],
        }, {
          uid: uid(), id: 'END', title: '结束阶段', description: '', backgroundImage: '', backgroundScene: '', terminal: true, options: [],
        }],
      }
      if (kind === 'enchantments') return { ...base, descriptionManual: true, className: 'NewEnchantment', title: '新附魔', description: '', extraText: '', icon: '', showAmount: true }
      return base
    }

    function newKeywordDraft(modId) {
      const n = (Date.now() % 100000).toString(36)
      const field = `Keyword${n}`
      return {
        uid: uid(), enabled: true, className: 'ModKeywords', fieldName: field,
        key: field, label: '新关键词', description: '', position: 'before',
        locKey: `${String(modId || 'MOD').toUpperCase().replace(/[^A-Z0-9_]/g, '_')}-${field.toUpperCase()}`,
      }
    }

    function newVariableDraft() {
      const n = (Date.now() % 100000).toString(36)
      return {
        uid: uid(), enabled: true, className: `Custom${n}Var`, key: `Custom-${n}`,
        label: '新动态变量', description: '', value: 0,
      }
    }

    function newTipDraft(modId) {
      const n = (Date.now() % 100000).toString(36).toUpperCase()
      return {
        uid: uid(), enabled: true,
        key: `${String(modId || 'MOD').toUpperCase().replace(/[^A-Z0-9_]/g, '_')}-TIP${n}`,
        label: '新悬浮提示', description: '',
      }
    }

    function newInlinePower() {
      return {
        uid: uid(), enabled: true, className: `InlinePower${Date.now().toString(36).slice(-5)}`, title: '新状态', description: '',
        smartDescription: '', remoteDescription: '', powerType: 'Buff', stackType: 'Counter', instanceType: 'None', icon: '', bigIcon: '',
      }
    }

    // Pool class names always follow the character class name, so the preset shows
    // exactly what the generator will emit: <Character>CardPool / RelicPool / PotionPool.
    function derivedPools(className) {
      const base = String(className || '').trim() || 'MyCharacter'
      return { cardPool: `${base}CardPool`, relicPool: `${base}RelicPool`, potionPool: `${base}PotionPool` }
    }

    function newCharacter() {
      const className = 'MyCharacter'
      const pools = derivedPools(className)
      return {
        uid: uid(), enabled: true, className, title: '新角色', description: '', maxHp: 80, startingGold: 99,
        gender: 'Neutral', color: '#8d7bff', ...pools,
      }
    }

    /**
     * A new character starts from the vanilla baseline: one standard Strike and
     * one standard Defend in its own pool, four starting copies of each. Class
     * names fall back to <Character>Strike / <Character>Defend when the project
     * already defines a card with the plain name.
     */
    function defaultStarterCards(character, existingCards = [], reservedNames = []) {
      const taken = new Set([
        ...(reservedNames || []).map((name) => String(name || '').toLowerCase()),
        ...(existingCards || []).map((card) => String(card?.className || '').toLowerCase()),
      ])
      const uniqueClass = (base) => {
        let candidate = base
        if (taken.has(candidate.toLowerCase())) candidate = `${character.className}${base}`
        let suffix = 2
        while (taken.has(candidate.toLowerCase())) {
          candidate = `${character.className}${base}${suffix}`
          suffix += 1
        }
        taken.add(candidate.toLowerCase())
        return candidate
      }
      return [
        {
          ...newCard(),
          className: uniqueClass('Strike'), title: '打击', type: 'Attack', rarity: 'Basic', target: 'AnyEnemy', cost: 1,
          hasAttack: true, damage: 6, hits: 1, upgradeDamage: 3, hasBlock: false, block: 0, upgradeBlock: 0,
          starter: true, starterCount: 4, starterFor: character.className, pool: '',
        },
        {
          ...newCard(),
          className: uniqueClass('Defend'), title: '防御', type: 'Skill', rarity: 'Basic', target: 'Self', cost: 1,
          hasAttack: false, damage: 0, hits: 1, upgradeDamage: 0, hasBlock: true, block: 5, upgradeBlock: 3,
          starter: true, starterCount: 4, starterFor: character.className, pool: '',
        },
      ]
    }

    /** Upsert the working character into the saved preset list. */
    function saveCharacterPreset(drafts) {
      const current = drafts.character
      if (!current) return drafts
      const list = Array.isArray(drafts.characters) ? drafts.characters : []
      const index = list.findIndex((entry) => entry.uid === current.uid)
      const previous = index >= 0 ? list[index] : null
      const saved = { ...current, savedAt: new Date().toISOString() }
      const characters = index >= 0 ? list.map((entry, i) => (i === index ? saved : entry)) : [...list, saved]
      const cards = (drafts.cards || []).map((card) => {
        if (card.starterFor && previous && card.starterFor === previous.className && previous.className !== saved.className) {
          return { ...card, starterFor: saved.className }
        }
        return card
      })
      return { ...drafts, character: saved, characters, cards }
    }

    function cardArchetypes(t) {
      return {
        strike: { label: t('card.attackSection'), card: { ...newCard(), className: 'Strike', title: '打击', damage: 6, upgradeDamage: 3, hits: 1 } },
        defend: { label: t('card.blockSection'), card: { ...newCard(), className: 'Defend', title: '防御', type: 'Skill', target: 'Self', hasAttack: false, damage: 0, hasBlock: true, block: 5, upgradeBlock: 3 } },
        heavy: { label: '重击', card: { ...newCard(), className: 'HeavyBlow', title: '重击', cost: 2, damage: 14, upgradeDamage: 4 } },
        multi: { label: '多段', card: { ...newCard(), className: 'MultiStrike', title: '多段攻击', damage: 3, hits: 2, upgradeDamage: 1 } },
        power: { label: '能力', card: { ...newCard(), className: 'NewPowerCard', title: '新能力', type: 'Power', target: 'Self', hasAttack: false, damage: 0, rarity: 'Uncommon' } },
        blank: { label: '空白', card: newCard() },
      }
    }

    const DESIGN_KINDS = ['overview', 'character', 'cards', 'relics', 'events', 'potions', 'powers', 'enchantments', 'legality', 'baseline', 'other']
    const DESIGN_STATUS = ['draft', 'review', 'approved']
    const DESIGN_CONTENT_KINDS = ['character', 'cards', 'relics', 'powers', 'potions', 'events', 'enchantments']

    function designKindLabel(t, kind) {
      const key = `design.kind.${kind}`
      const value = t(key)
      return value === key ? String(kind || '') : value
    }

    function designTemplate(kind) {
      const now = new Date().toISOString()
      const common = { uid: uid(), kind, version: '0.1.0', status: 'draft', acceptance: '', createdAt: now, updatedAt: now }
      if (kind === 'legality') {
        return {
          ...common,
          title: '合法性审查清单',
          content: [
            '# 合法性审查清单',
            '',
            '## 素材与授权',
            '- 图像 / 音频 / 字体来源：',
            '- 是否允许随 mod 分发：',
            '- 是否使用了游戏原版素材（是否允许）：',
            '',
            '## 依赖与兼容',
            '- 依赖的 mod / 库（含版本）：',
            '- 与 RitsuLib 版本的兼容范围：',
            '- 是否修改原版存档结构：',
            '- 多人模式影响：',
            '',
            '## 内容边界',
            '- 是否包含原版内容的直接复制：',
            '- 是否绕过游戏内购 / 联机校验：',
            '- 是否包含可能违规的文本 / 图像：',
            '',
            '## 结论',
            '- 待审查：',
          ].join('\n'),
        }
      }
      return {
        ...common,
        title: '设计总览',
        content: [
          '# 设计目标',
          '',
          '（这个 mod 想让玩家获得什么体验？）',
          '',
          '## 内容范围',
          '- 角色：',
          '- 卡牌：',
          '- 状态：',
          '- 遗物：',
          '- 事件：',
          '- 药水：',
          '- 附魔：',
          '',
          '## 设计约束',
          '- 平衡目标：',
          '- 兼容性目标：',
          '- 不打算实现的内容：',
          '',
          '## 验收要点',
          '- ',
        ].join('\n'),
      }
    }

    function baselineDoc(drafts, project) {
      const now = new Date().toISOString()
      const lines = [
        '# 设计基线（自动生成）',
        '',
        `- 工程：${project?.modId || '—'}（${project?.root || '—'}）`,
        `- 生成时间：${now}`,
        '',
      ]
      const character = drafts.character
      lines.push('## 角色', character ? `- ${character.title || character.className}（${character.className}）HP ${character.maxHp} / 金币 ${character.startingGold}` : '- （未定义）', '')
      const sections = [
        ['cards', '卡牌', (item) => `- ${item.title || item.className}（${item.className}）— ${item.cost} 费 · ${item.type} · ${item.rarity}`],
        ['powers', '状态', (item) => `- ${item.title || item.className}（${item.className}）— ${item.powerType || ''} · ${item.stackType || ''}`],
        ['relics', '遗物', (item) => `- ${item.title || item.className}（${item.className}）— ${item.rarity}`],
        ['events', '事件', (item) => `- ${item.title || item.className}（${item.className}）— ${item.act || ''}`],
        ['potions', '药水', (item) => `- ${item.title || item.className}（${item.className}）— ${item.rarity}`],
        ['enchantments', '附魔', (item) => `- ${item.title || item.className}（${item.className}）`],
      ]
      for (const [key, label, format] of sections) {
        const items = (drafts[key] || []).filter((item) => item.enabled !== false)
        lines.push(`## ${label}（${items.length}）`, ...(items.length ? items.map(format) : ['- （未定义）']), '')
      }
      lines.push('## 用途', '后续审查时，以本文档为设计基线，对比实际生成/制作的 mod（代码、数据、本地化）与设计的偏差。', '')
      return {
        uid: uid(), title: '设计基线', kind: 'baseline', version: '0.1.0', status: 'draft',
        content: lines.join('\n'), acceptance: '', createdAt: now, updatedAt: now,
      }
    }

    const CONSOLE_STORAGE_KEY = 'mod-studio.console.v1'
    const CONSOLE_LIMIT = 300
    const CONSOLE_IGNORED_ACTIONS = new Set(['state', 'assets', 'source-state', 'source-list', 'source-file', 'source-search', 'source-read', 'save-drafts', 'knowledge'])
    let consoleLogCache = null
    const consoleLogListeners = new Set()

    function readConsoleLogs() {
      if (consoleLogCache) return consoleLogCache
      try {
        const parsed = JSON.parse(localStorage.getItem(CONSOLE_STORAGE_KEY) || '[]')
        consoleLogCache = Array.isArray(parsed) ? parsed.slice(0, CONSOLE_LIMIT) : []
      } catch {
        consoleLogCache = []
      }
      return consoleLogCache
    }

    function persistConsoleLogs(logs) {
      consoleLogCache = logs.slice(0, CONSOLE_LIMIT)
      try { localStorage.setItem(CONSOLE_STORAGE_KEY, JSON.stringify(consoleLogCache)) } catch {}
      for (const listener of consoleLogListeners) listener(consoleLogCache)
    }

    function appendConsoleLog(action, level, data) {
      if (!action || CONSOLE_IGNORED_ACTIONS.has(action)) return
      const entry = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        at: new Date().toISOString(),
        action,
        level,
        data: data || {},
      }
      persistConsoleLogs([entry, ...readConsoleLogs()])
    }

    function clearConsoleLogs() {
      persistConsoleLogs([])
    }

    function useConsoleLogs() {
      const [logs, setLogs] = useState(() => readConsoleLogs())
      useEffect(() => {
        consoleLogListeners.add(setLogs)
        setLogs(readConsoleLogs())
        return () => consoleLogListeners.delete(setLogs)
      }, [])
      return logs
    }

    function consoleActionLabel(t, action) {
      const key = `console.action.${action}`
      const value = t(key)
      return value === key ? action : value
    }

    function consoleSummary(t, entry) {
      const data = entry.data || {}
      if (entry.level === 'error') return data.error || t('console.failed')
      switch (entry.action) {
        case 'localize':
          return fill(t('console.localizeResult'), { count: data.files ?? 0 })
        case 'translate-localization':
          return fill(t('console.translateResult'), { translated: data.translated ?? 0, skipped: data.skipped ?? 0, failed: data.failed ?? 0 })
        case 'sync':
          return fill(t('console.syncResult'), { written: data.written ?? 0, updated: data.updated ?? 0, removed: data.removed ?? 0, conflicts: data.conflicts ?? 0 })
        case 'project-settings':
          return fill(t('console.settingsResult'), { library: data.library || 'none', count: data.dependencies ?? 0 })
        case 'set-project':
          return data.projectId ? fill(t('console.projectResult'), { id: data.projectId }) : t('console.ok')
        case 'scan':
          return fill(t('console.scanResult'), { files: data.filesScanned ?? 0 })
        case 'create-enum':
          return data.file ? fill(t('console.enumResult'), { file: data.file }) : t('console.ok')
        case 'read-doc':
          return data.path ? fill(t('console.docResult'), { path: data.path }) : t('console.ok')
        case 'parse-design':
          return fill(t('console.parseResult'), { count: data.candidates ?? 0 })
        case 'import-presets':
          return fill(t('console.importResult'), { count: data.imported ?? 0, skipped: data.skipped ?? 0 })
        case 'preview-generation':
          return fill(t('console.previewResult'), { count: data.generated ?? 0, diagnostics: data.diagnostics ?? 0 })
        case 'create-project':
          return data.modId ? `${t('project.created')}: ${data.modId}` : t('console.ok')
        case 'compile-project':
          return data.passed
            ? fill(t('console.compileOk'), { seconds: ((data.durationMs ?? 0) / 1000).toFixed(1), warnings: data.warningCount ?? 0 })
            : fill(t('console.compileFail'), { errors: data.errorCount ?? 0, warnings: data.warningCount ?? 0 })
        case 'delete-character':
          return fill(t('console.deleteCharacter'), {
            character: data.character || '', pools: data.pools ?? 0,
            cards: data.cards ?? 0, relics: data.relics ?? 0, potions: data.potions ?? 0,
          })
        case 'create-pool':
          return data.file ? fill(t('console.poolCreated'), { name: data.poolName || '', file: data.file }) : t('console.ok')
        case 'delete-pool':
          return data.file ? fill(t('console.poolDeleted'), { name: data.poolName || '', file: data.file }) : t('console.ok')
        default:
          return t('console.ok')
      }
    }

    function consoleDetail(entry) {
      const data = entry.data || {}
      if (entry.level === 'error') return data.code ? `${data.code}: ${data.error}` : data.error
      if (entry.action === 'localize' && Array.isArray(data.fileList) && data.fileList.length) return data.fileList.join('\n')
      if (entry.action === 'translate-localization' && Array.isArray(data.fileList) && data.fileList.length) return data.fileList.join('\n')
      if (entry.action === 'sync' && Array.isArray(data.conflictList) && data.conflictList.length) return data.conflictList.join('\n')
      if (entry.action === 'create-enum' && Array.isArray(data.fields) && data.fields.length) return data.fields.join(', ')
      if (entry.action === 'parse-design' && Array.isArray(data.candidateList) && data.candidateList.length) return data.candidateList.join('\n')
      if (entry.action === 'preview-generation' && Array.isArray(data.fileList) && data.fileList.length) return data.fileList.join('\n')
      if (entry.action === 'compile-project') {
        const lines = []
        if (Array.isArray(data.errorList) && data.errorList.length) lines.push(...data.errorList.map((line) => `error   ${line}`))
        if (Array.isArray(data.warningList) && data.warningList.length) lines.push(...data.warningList.map((line) => `warning ${line}`))
        if (lines.length) return lines.join('\n')
        return data.tail || ''
      }
      if (entry.action === 'delete-character') {
        const lines = []
        if (Array.isArray(data.removedList) && data.removedList.length) lines.push(`${t('console.removed')}: ${data.removedList.join(', ')}`)
        if (Array.isArray(data.referenceList) && data.referenceList.length) {
          lines.push(t('console.stillReferenced'))
          lines.push(...data.referenceList)
        }
        return lines.join('\n')
      }
      return data.detail || ''
    }

    function consoleActionData(action, body, payload) {
      const result = body || {}
      if (action === 'localize') return { files: result.files?.length ?? 0, fileList: result.files || [] }
      if (action === 'translate-localization') return { translated: result.translated ?? 0, skipped: result.skipped ?? 0, failed: result.failed ?? 0, fileList: (result.files || []).map((file) => file.name) }
      if (action === 'sync') {
        const report = result.report || {}
        return {
          written: report.written?.length ?? 0,
          updated: report.updated?.length ?? 0,
          removed: report.removed?.length ?? 0,
          conflicts: report.conflicts?.length ?? 0,
          conflictList: (report.conflicts || []).slice(0, 20).map((entry) => `${entry.path || ''}: ${entry.reason || ''}`),
        }
      }
      if (action === 'project-settings') return { library: result.project?.library, dependencies: result.project?.externalDependencies?.length ?? 0 }
      if (action === 'set-project') return { projectId: result.project?.modId || result.project?.modName }
      if (action === 'scan') return { filesScanned: result.scan?.filesScanned ?? 0 }
      if (action === 'create-enum') return { file: result.file, fields: (payload?.fields || []).map((field) => `${field.name}${field.value !== undefined && field.value !== '' ? ' = ' + field.value : ''}`) }
      if (action === 'read-doc') return { path: payload?.path }
      if (action === 'parse-design') return { candidates: result.candidates?.length ?? 0, candidateList: (result.candidates || []).slice(0, 20).map((candidate) => `[${candidate.kind}] ${candidate.name} (${candidate.className})`) }
      if (action === 'import-presets') return { imported: result.imported?.length ?? 0, skipped: result.skipped?.length ?? 0, detail: (result.imported || []).map((entry) => `${entry.kind}/${entry.className}`).join(', ') }
      if (action === 'preview-generation') return { generated: result.totalGenerated ?? 0, diagnostics: result.diagnostics?.length ?? 0, fileList: (result.files || []).map((file) => file.path) }
      if (action === 'create-project') return { modId: result.modId, detail: result.root }
      if (action === 'compile-project') {
        const errors = result.errors || []
        const warnings = result.warnings || []
        return {
          passed: result.passed === true,
          errorCount: errors.length,
          warningCount: warnings.length,
          durationMs: result.durationMs ?? 0,
          errorList: errors.slice(0, 40).map((entry) => `${entry.file}:${entry.line} · ${entry.code} · ${entry.message}`),
          warningList: warnings.slice(0, 20).map((entry) => `${entry.file}:${entry.line} · ${entry.code} · ${entry.message}`),
          tail: result.tail || '',
        }
      }
      if (action === 'delete-character') {
        const removed = result.removed || {}
        return {
          character: payload?.className || '',
          cards: (removed.cards || []).length,
          relics: (removed.relics || []).length,
          potions: (removed.potions || []).length,
          pools: (removed.pools || []).length,
          removedList: [...(removed.cards || []), ...(removed.relics || []), ...(removed.potions || []), ...(removed.pools || [])],
          referenceList: (result.references || []).map((entry) => `${entry.file}:${entry.line} · ${entry.name}`),
          sync: result.report || {},
        }
      }
      if (action === 'create-pool') return { file: result.file, poolName: payload?.className, poolKind: payload?.kind }
      if (action === 'delete-pool') return { file: result.removed, poolName: payload?.className, poolKind: payload?.kind }
      if (action === 'pools') return { pools: (result.pools || []).length }
      return {}
    }

    class ApiError extends Error {
      constructor(message, code, status) {
        super(message)
        this.code = code
        this.status = status
      }
    }

    async function api(action, payload) {
      let response
      try {
        response = await fetch(new URL(API, document.baseURI).href, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action, ...(PROJECT_ACTIONS.has(action) ? { projectRoot: ACTIVE_PROJECT_ROOT } : {}), ...(payload || {}) }),
        })
      } catch (error) {
        appendConsoleLog(action, 'error', { error: error?.message || 'Network request failed.', code: 'network' })
        throw new ApiError(error?.message || 'Network request failed.', 'network', 0)
      }
      let body = null
      try {
        body = await response.json()
      } catch {
        body = null
      }
      if (!response.ok || !body || body.ok === false) {
        const message = body?.error?.message || `HTTP ${response.status}`
        const code = body?.error?.code || 'http'
        appendConsoleLog(action, 'error', { error: message, code })
        throw new ApiError(message, code, response.status)
      }
      appendConsoleLog(action, 'success', consoleActionData(action, body, payload))
      return body
    }

    function Markdown({ text, onLink }) {
      const blocks = useMemo(() => {
        const result = []
        const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
        let code = null
        let list = null
        let table = null
        const flushList = () => { if (list) { result.push({ type: 'ul', items: list }); list = null } }
        const flushTable = () => { if (table) { result.push({ type: 'table', rows: table }); table = null } }
        for (const line of lines) {
          if (line.startsWith('```')) {
            flushList(); flushTable()
            if (code === null) code = []
            else { result.push({ type: 'code', text: code.join('\n') }); code = null }
            continue
          }
          if (code !== null) { code.push(line); continue }
          if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
            const cells = line.trim().slice(1, -1).replace(/\\\|/g, '\u0000').split('|').map((cell) => cell.replace(/\u0000/g, '|').trim())
            if (cells.every((cell) => /^:?-{2,}:?$/.test(cell))) continue
            if (!table) { flushList(); table = [] }
            table.push(cells)
            continue
          }
          flushTable()
          if (/^\s*[-*] /.test(line)) {
            if (!list) { flushList(); list = [] }
            list.push(line.replace(/^\s*[-*] /, ''))
            continue
          }
          flushList()
          if (line.startsWith('### ')) result.push({ type: 'h3', text: line.slice(4) })
          else if (line.startsWith('## ')) result.push({ type: 'h2', text: line.slice(3) })
          else if (line.startsWith('# ')) result.push({ type: 'h1', text: line.slice(2) })
          else if (line.startsWith('> ')) result.push({ type: 'quote', text: line.slice(2) })
          else if (line.trim() === '') result.push({ type: 'gap' })
          else result.push({ type: 'p', text: line })
        }
        flushList(); flushTable()
        if (code !== null) result.push({ type: 'code', text: code.join('\n') })
        return result
      }, [text])

      const inline = (value) => {
        const parts = []
        const pattern = /(`[^`]+`|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*)/g
        let last = 0
        let match
        while ((match = pattern.exec(value)) !== null) {
          if (match.index > last) parts.push(value.slice(last, match.index))
          const token = match[0]
          if (token.startsWith('`')) parts.push(h('code', { key: parts.length }, token.slice(1, -1)))
          else if (token.startsWith('**')) parts.push(h('strong', { key: parts.length }, token.slice(2, -2)))
          else {
            const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)
            const href = link[2]
            const local = /^([a-z0-9-]+)\.md$/i.exec(href)
            if (local && onLink) {
              parts.push(h('a', { key: parts.length, href: '#', onClick: (event) => { event.preventDefault(); onLink(local[1]) } }, link[1]))
            } else {
              parts.push(h('a', { key: parts.length, href, target: '_blank', rel: 'noreferrer' }, link[1]))
            }
          }
          last = pattern.lastIndex
        }
        if (last < value.length) parts.push(value.slice(last))
        return parts
      }

      return h('div', { className: 'ms2-md' }, blocks.map((block, index) => {
        if (block.type === 'code') return h('pre', { key: index, className: 'ms2-pre' }, block.text)
        if (block.type === 'gap') return h('div', { key: index, className: 'ms2-gap' })
        if (block.type === 'ul') return h('ul', { key: index, className: 'ms2-mdList' }, block.items.map((item, itemIndex) => h('li', { key: itemIndex }, inline(item))))
        if (block.type === 'quote') return h('blockquote', { key: index, className: 'ms2-quote' }, inline(block.text))
        if (block.type === 'table') return h('div', { key: index, className: 'ms2-tableWrap' }, h('table', { className: 'ms2-table' },
          h('thead', null, h('tr', null, block.rows[0].map((cell, cellIndex) => h('th', { key: cellIndex }, inline(cell))))),
          h('tbody', null, block.rows.slice(1).map((row, rowIndex) => h('tr', { key: rowIndex }, row.map((cell, cellIndex) => h('td', { key: cellIndex }, inline(cell)))))),
        ))
        const tag = block.type === 'h1' ? 'h1' : block.type === 'h2' ? 'h2' : block.type === 'h3' ? 'h3' : 'p'
        return h(tag, { key: index }, inline(block.text))
      }))
    }

    function StatusDot({ t, status, compact }) {
      const map = {
        synced: { icon: 'checkCircle', label: t('status.synced'), title: t('status.syncedTitle') },
        unsynced: { icon: 'alert', label: t('status.unsynced'), title: t('status.unsyncedTitle') },
        code: { icon: 'code', label: t('status.code'), title: t('status.codeTitle') },
        draft: { icon: 'dot', label: t('status.draft'), title: t('status.draft') },
      }
      const entry = map[status] || map.draft
      return h('span', { className: `ms2-status is-${status}${compact ? ' compact' : ''}`, title: entry.title }, h(Icon, { name: entry.icon, size: 13 }), compact ? null : h('span', null, entry.label))
    }

    function statusFor(state, kind, className, isDraft) {
      if (!className) return 'draft'
      const folders = { character: 'Characters', cards: 'Cards', relics: 'Relics', powers: 'Powers', potions: 'Potions', events: 'Events', enchantments: 'Enchantments' }
      const relative = `Scripts/ModStudio/Generated/${folders[kind] || kind}/${className}.cs`
      if ((state?.manifest?.files || []).includes(relative)) return 'synced'
      if ((state?.scan?.items || []).some((item) => item.className === className && !item.isGenerated)) return 'code'
      return isDraft ? 'unsynced' : 'draft'
    }

    function PageHeader({ t, title, hint, actions }) {
      return h('div', { className: 'ms2-pageHead' },
        h('div', { className: 'ms2-pageTitle' }, h('h2', null, title), hint ? h('p', null, hint) : null),
        actions ? h('div', { className: 'ms2-pageActions' }, actions) : null,
      )
    }

    // Entry point for "generate a preset from a detailed design": every preset
    // surface offers it so the author does not have to start from the design page.
    function DesignGenButton({ t, kind, onGenerateFromDesign }) {
      if (!onGenerateFromDesign) return null
      return h('button', { type: 'button', className: 'ms2-btn', onClick: () => onGenerateFromDesign(kind) },
        h(Icon, { name: 'wand', size: 14 }), t('designGen.button'))
    }
    function SubTabs({ t, value, onChange, presetLabel }) {
      return h('div', { className: 'ms2-subtabs' },
        h('button', { type: 'button', className: value === 'library' ? 'is-active' : '', onClick: () => onChange('library') }, h(Icon, { name: 'library', size: 14 }), t('page.library')),
        h('button', { type: 'button', className: value === 'preset' ? 'is-active' : '', onClick: () => onChange('preset') }, h(Icon, { name: 'plus', size: 14 }), presetLabel),
        h('button', { type: 'button', className: value === 'pools' ? 'is-active' : '', onClick: () => onChange('pools') }, h(Icon, { name: 'package', size: 14 }), t('pool.subtab')),
      )
    }

    function Empty({ t, children }) {
      return h('div', { className: 'ms2-empty' },
        h('div', { className: 'ms2-emptyIcon' }, h(Icon, { name: 'wand', size: 26 })),
        h('p', null, children || t('collection.noItems')),
      )
    }

    function FieldRow({ label, children, full }) {
      return h('label', { className: full ? 'ms2-field ms2-full' : 'ms2-field' }, h('span', { className: 'ms2-label' }, label), children)
    }

    function TextInput(props) {
      return h('input', { className: 'ms2-input', ...props })
    }

    function NumberInput(props) {
      return h('input', { className: 'ms2-input', type: 'number', ...props })
    }

    function SelectInput({ options, labels, ...props }) {
      return h('select', { className: 'ms2-input', ...props }, (options || []).map((option) => h('option', { key: option, value: option }, (labels && labels[option]) || option)))
    }

    function Check({ label, checked, onChange }) {
      return h('label', { className: 'ms2-check' }, h('input', { type: 'checkbox', checked: checked === true, onChange: (event) => onChange(event.target.checked) }), h('span', null, label))
    }

    function ImageInput({ label, value, onChange, images, listId }) {
      return h('label', { className: 'ms2-field ms2-full' },
        h('span', { className: 'ms2-label' }, label),
        h('div', { className: 'ms2-inputRow' },
          h('input', { className: 'ms2-input', list: listId, value: value || '', onChange: (event) => onChange(event.target.value), placeholder: 'res://… or images/…' }),
          h('span', { className: 'ms2-imageBadge' }, h(Icon, { name: 'image', size: 14 })),
        ),
        h('datalist', { id: listId }, (images || []).slice(0, 500).map((image) => h('option', { key: image, value: image }))),
      )
    }

    function ImagePreview({ path, className, emptyText }) {
      return h('div', { className: 'ms2-artPreview' },
        path ? h('img', { src: assetUrl(path), alt: '', loading: 'lazy', onError: (event) => { event.currentTarget.style.display = 'none' } }) : h('span', null, emptyText || '—'),
        h('span', { className: 'ms2-artPath' }, path || (className ? `${className}.png` : '')),
      )
    }

    function SyncReport({ t, report }) {
      if (!report) return null
      return h('div', { className: 'ms2-report' },
        h(Icon, { name: 'checkCircle', size: 14 }),
        h('strong', null, t('sync.report')),
        h('span', null, ` ${formatTime(report.at)} · `),
        h('span', null, `${t('sync.written')} ${report.written?.length ?? 0} · ${t('sync.updated')} ${report.updated?.length ?? 0} · ${t('sync.removed')} ${report.removed?.length ?? 0} · ${t('sync.conflicts')} ${report.conflicts?.length ?? 0}`),
        report.conflicts && report.conflicts.length > 0
          ? h('details', null, h('summary', null, t('sync.conflicts')), h('pre', { className: 'ms2-pre' }, report.conflicts.map((entry) => `${entry.path}: ${entry.reason}`).join('\n')))
          : null,
        report.diagnostics && report.diagnostics.length > 0
          ? h('details', null, h('summary', null, t('sync.diagnostics')), h('pre', { className: 'ms2-pre' }, report.diagnostics.map((entry) => `${entry.level} ${entry.kind}/${entry.className || '-'}: ${entry.message}`).join('\n')))
          : null,
      )
    }

    /* ------------------------------------------------------------------ */
    /* Overview                                                           */
    /* ------------------------------------------------------------------ */

    function HoverTipsPage({ t, project, drafts, onTipsChange }) {
      const tips = drafts.tips || []
      const [query, setQuery] = useState('')
      const [selected, setSelected] = useState(null)
      const [editor, setEditor] = useState(null)
      const [editing, setEditing] = useState(false)
      const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase()
        return tips.filter((entry) => !needle || `${entry.key} ${entry.label} ${entry.description || ''}`.toLowerCase().includes(needle))
      }, [tips, query])
      const current = tips.find((entry) => entry.uid === selected) || null
      useEffect(() => { if (selected && !tips.some((entry) => entry.uid === selected)) setSelected(null) }, [tips, selected])
      useEffect(() => { if (!selected && filtered.length > 0) setSelected(filtered[0].uid) }, [filtered, selected])
      const usage = (key) => {
        const ref = `custom:${key}`
        const cards = (drafts.cards || []).filter((entry) => (entry.hoverTips || []).includes(ref)).length
        const relics = (drafts.relics || []).filter((entry) => (entry.hoverTips || []).includes(ref)).length
        return { cards, relics }
      }
      const start = () => { setEditor({ value: newTipDraft(project.modId) }); setEditing(false) }
      const edit = () => { if (!current) return; setEditor({ value: { ...current } }); setEditing(true) }
      const save = () => {
        if (!editor) return
        const value = editor.value
        const exists = tips.some((entry) => entry.uid === value.uid)
        onTipsChange(exists ? tips.map((entry) => entry.uid === value.uid ? value : entry) : [...tips, value])
        setSelected(value.uid)
        setEditor(null)
        setEditing(false)
      }
      const remove = () => {
        if (!current) return
        onTipsChange(tips.filter((entry) => entry.uid !== current.uid))
        setSelected(null)
      }
      return h('div', { className: 'ms2-page' },
        h(PageHeader, {
          t, title: t('tab.tips'), hint: t('card.tipHint'),
          actions: h('button', { type: 'button', className: 'ms2-btn accent', onClick: start }, h(Icon, { name: 'plus', size: 14 }), t('card.newTip')),
        }),
        h('div', { className: 'ms2-toolbar' },
          h('div', { className: 'ms2-search' }, h(Icon, { name: 'search', size: 15 }), h('input', { className: 'ms2-input', placeholder: t('card.searchVariables'), value: query, onChange: (event) => setQuery(event.target.value) })),
          h('span', { className: 'ms2-pill muted' }, `${tips.length} · ${fill(t('page.filtered'), { count: filtered.length })}`),
        ),
        h('div', { className: 'ms2-library ms2-keywordLibrary' },
          h('div', { className: 'ms2-keywordList' },
            filtered.length === 0 ? h(Empty, { t }, t('card.noTips')) : filtered.map((entry) => {
              const used = usage(entry.key)
              return h('button', {
                key: entry.uid, type: 'button', className: `ms2-keywordRow${entry.uid === selected ? ' is-selected' : ''}`,
                onClick: () => setSelected(entry.uid),
              },
                h('span', { className: 'ms2-keywordRowBar is-before' }),
                h('span', { className: 'ms2-keywordRowMain' },
                  h('strong', { title: entry.label }, entry.label || entry.key),
                  h('span', { className: 'ms2-keywordRowSub' }, `${entry.key} · ${used.cards + used.relics} 次引用`),
                ),
              )
            }),
          ),
          h('div', { className: 'ms2-detailPane' },
            current ? h('div', { className: 'ms2-detail' },
              h('div', { className: 'ms2-detailHead' }, h('h3', null, current.label || current.key), h('span', { className: 'ms2-pill' }, t('card.originCustom'))),
              h('p', { className: 'ms2-desc' }, current.description ? h(RichText, { text: current.description }) : h('span', { className: 'ms2-hint' }, '—')),
              h('div', { className: 'ms2-kvs' },
                h('div', { className: 'ms2-kv' }, h('span', null, t('card.tipKey')), h('code', { title: current.key }, current.key)),
                h('div', { className: 'ms2-kv' }, h('span', null, t('card.keywordLocKey')), h('code', null, `${current.key}.title / .description`)),
                h('div', { className: 'ms2-kv' }, h('span', null, 'cards'), h('code', null, String(usage(current.key).cards))),
                h('div', { className: 'ms2-kv' }, h('span', null, 'relics'), h('code', null, String(usage(current.key).relics))),
              ),
              h('div', { className: 'ms2-detailActions' },
                h('button', { type: 'button', className: 'ms2-btn accent', onClick: edit }, h(Icon, { name: 'edit', size: 14 }), t('common.save')),
                h('button', { type: 'button', className: 'ms2-btn danger', onClick: remove }, h(Icon, { name: 'trash', size: 14 }), t('collection.delete')),
              ),
            ) : h(Empty, { t }, t('card.noTips')),
          ),
        ),
        editor ? h(Modal, { title: editing ? t('card.editTip') : t('card.newTip'), onClose: () => setEditor(null), wide: true },
          h('div', { className: 'ms2-fields' },
            h(FieldRow, { label: t('card.tipKey') }, h(TextInput, { value: editor.value.key || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, key: event.target.value } }) })),
            h(FieldRow, { label: t('card.tipLabel') }, h(TextInput, { value: editor.value.label || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, label: event.target.value } }) })),
            h(FieldRow, { label: t('card.tipDescription'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 4, value: editor.value.description || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, description: event.target.value } }) })),
            h('p', { className: 'ms2-hint ms2-full' }, t('card.tipHint')),
          ),
          h('div', { className: 'ms2-modalActions' },
            h('button', { type: 'button', className: 'ms2-btn', onClick: () => setEditor(null) }, t('common.cancel')),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: save }, h(Icon, { name: 'save', size: 14 }), t('common.save')),
          ),
        ) : null,
      )
    }


    function SourceAreaPage({ t, status, onStatus, pickDirectory }) {
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const [manual, setManual] = useState('')
      const [manualOpen, setManualOpen] = useState(false)
      const [treePath, setTreePath] = useState('')
      const [entries, setEntries] = useState([])
      const [treeLoading, setTreeLoading] = useState(false)
      const [doc, setDoc] = useState(null)
      const [searchQuery, setSearchQuery] = useState('')
      const [searchGlob, setSearchGlob] = useState('')
      const [searchRegex, setSearchRegex] = useState(false)
      const [searching, setSearching] = useState(false)
      const [searchResult, setSearchResult] = useState(null)
      const sourceRequests = useRef({ root: status?.root, tree: 0, doc: 0, search: 0 })
      if (sourceRequests.current.root !== status?.root) sourceRequests.current = { root: status?.root, tree: 0, doc: 0, search: 0 }
      const currentRequest = (scope, kind, id) => sourceRequests.current === scope && scope[kind] === id

      const configured = Boolean(status?.configured && status?.exists && status?.hasProject)

      const mount = async (value) => {
        setBusy(true); setError(null)
        try {
          const result = await api('source-configure', { path: value })
          onStatus?.(result.state)
          setManualOpen(false)
          setTreePath('')
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      }
      const choose = async () => {
        setError(null)
        try {
          const picked = await pickDirectory()
          if (picked) await mount(picked)
        } catch {
          setManualOpen(true)
        }
      }
      const clear = async () => {
        setBusy(true); setError(null)
        try {
          const result = await api('source-clear')
          onStatus?.(result.state)
          setEntries([]); setDoc(null); setSearchResult(null)
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      }
      const loadTree = async (relative) => {
        const scope = sourceRequests.current, id = ++scope.tree
        setTreeLoading(true); setError(null)
        try {
          const result = await api('source-list', { path: relative || '' })
          if (!currentRequest(scope, 'tree', id)) return
          setEntries(result.entries || [])
          setTreePath(result.path || '')
          setSearchResult(null)
        } catch (err) {
          if (currentRequest(scope, 'tree', id)) setError(err.message)
        } finally {
          if (currentRequest(scope, 'tree', id)) setTreeLoading(false)
        }
      }
      const openFile = async (relative, line) => {
        const scope = sourceRequests.current, id = ++scope.doc
        setError(null)
        try {
          const result = await api('source-read', {
            path: relative,
            offset: line ? Math.max(1, line - 25) : 1,
            limit: 2000,
          })
          if (currentRequest(scope, 'doc', id)) setDoc(result)
        } catch (err) {
          if (currentRequest(scope, 'doc', id)) setError(err.message)
        }
      }
      const loadMore = async () => {
        if (!doc || doc.binary || doc.eof) return
        const scope = sourceRequests.current, id = ++scope.doc
        try {
          const result = await api('source-read', { path: doc.path, offset: (doc.offset + doc.lines) || 1, limit: 2000 })
          if (currentRequest(scope, 'doc', id)) setDoc({ ...result, offset: doc.offset, lines: doc.lines + result.lines, text: `${doc.text}\n${result.text}`, eof: result.eof })
        } catch (err) {
          if (currentRequest(scope, 'doc', id)) setError(err.message)
        }
      }
      const runSearch = async () => {
        if (!searchQuery.trim()) return
        const scope = sourceRequests.current, id = ++scope.search
        setSearching(true); setError(null)
        try {
          const result = await api('source-search', { query: searchQuery, glob: searchGlob, regex: searchRegex, limit: 100 })
          if (currentRequest(scope, 'search', id)) setSearchResult(result)
        } catch (err) {
          if (currentRequest(scope, 'search', id)) setError(err.message)
        } finally {
          if (currentRequest(scope, 'search', id)) setSearching(false)
        }
      }
      useEffect(() => {
        setDoc(null); setSearchResult(null); setSearching(false)
        if (configured) loadTree('')
        return () => { const scope = sourceRequests.current; scope.tree++; scope.doc++; scope.search++ }
      }, [configured, status?.root])

      if (!configured) {
        return h('div', { className: 'ms2-page ms2-scroll' },
          h(PageHeader, { t, title: t('source.title'), hint: t('source.hint') }),
          h('div', { className: 'ms2-sourceSetup' },
            h('div', { className: 'ms2-sourceSetupIcon' }, h(Icon, { name: 'folder', size: 34 })),
            h('h2', null, t('source.requiredTitle')),
            h('p', null, t('source.requiredBody')),
            h('p', { className: 'ms2-hint' }, t('source.requiredHint')),
            h('div', { className: 'ms2-actionsRow' },
              h('button', { type: 'button', className: 'ms2-btn accent', disabled: busy, onClick: choose }, h(Icon, { name: 'folder', size: 15 }), t('source.choose')),
              h('button', { type: 'button', className: 'ms2-btn', disabled: busy, onClick: () => setManualOpen((open) => !open) }, t('source.path')),
            ),
            manualOpen ? h('div', { className: 'ms2-manual' },
              h('input', { className: 'ms2-input', value: manual, placeholder: t('source.pathPlaceholder'), onChange: (event) => setManual(event.target.value), onKeyDown: (event) => { if (event.key === 'Enter') mount(manual) } }),
              h('button', { type: 'button', className: 'ms2-btn accent', disabled: busy || !manual.trim(), onClick: () => mount(manual) }, t('source.save')),
            ) : null,
            status?.configured && !status?.exists ? h('p', { className: 'ms2-errorText' }, t('source.error')) : null,
            status?.configured && status?.exists && !status?.hasProject ? h('p', { className: 'ms2-errorText' }, t('source.noProject')) : null,
            error ? h('p', { className: 'ms2-errorText' }, error) : null,
            h('p', { className: 'ms2-hint' }, t('source.chooseHint')),
          ),
        )
      }

      const parent = treePath.includes('/') ? treePath.slice(0, treePath.lastIndexOf('/')) : ''
      return h('div', { className: 'ms2-page' },
        h(PageHeader, { t, title: t('source.title'), hint: t('source.hint'), actions: h('div', { className: 'ms2-actionsRow' },
          h('button', { type: 'button', className: 'ms2-btn tiny', onClick: choose, disabled: busy }, h(Icon, { name: 'folder', size: 13 }), t('source.change')),
          h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => loadTree(treePath), disabled: busy || treeLoading }, h(Icon, { name: 'refresh', size: 13 }), t('source.refresh')),
          h('button', { type: 'button', className: 'ms2-btn tiny danger', onClick: clear, disabled: busy }, t('source.clear')),
        ) }),
        h('div', { className: 'ms2-sourceStatus' },
          h(Icon, { name: 'folder', size: 15 }),
          h('code', { title: status.root }, status.root),
          h('span', { className: 'ms2-pill' }, status.projectName || t('source.project')),
          h('span', { className: 'ms2-pill muted' }, t('source.configured')),
        ),
        h('div', { className: 'ms2-toolbar' },
          h('div', { className: 'ms2-search' }, h(Icon, { name: 'search', size: 15 }), h('input', { className: 'ms2-input', placeholder: t('source.searchPlaceholder'), value: searchQuery, onChange: (event) => setSearchQuery(event.target.value), onKeyDown: (event) => { if (event.key === 'Enter') runSearch() } })),
          h('input', { className: 'ms2-input ms2-sourceGlob', value: searchGlob, placeholder: '*.cs', onChange: (event) => setSearchGlob(event.target.value) }),
          h(Check, { label: 'regex', checked: searchRegex, onChange: setSearchRegex }),
          h('button', { type: 'button', className: 'ms2-btn accent', onClick: runSearch, disabled: searching || !searchQuery.trim() }, h(Icon, { name: 'search', size: 14 }), searching ? t('source.searching') : t('source.search')),
        ),
        error ? h('p', { className: 'ms2-errorText' }, error) : null,
        h('div', { className: 'ms2-sourceSplit' },
          h('div', { className: 'ms2-sourceTree' },
            h('div', { className: 'ms2-sourceTreeHead' },
              h('button', { type: 'button', className: 'ms2-iconBtn', disabled: !treePath || Boolean(searchResult), onClick: () => loadTree(parent), title: t('source.back') }, h(Icon, { name: 'back', size: 14 })),
              h('span', { className: 'ms2-sourceTreePath', title: treePath || t('source.root') }, searchResult ? `${t('source.search')}: ${searchResult.query}` : (treePath || t('source.root'))),
            ),
            searchResult
              ? h('div', { className: 'ms2-sourceResults' },
                h('p', { className: 'ms2-hint' }, `${searchResult.results.length} ${t('source.matches')} · ${searchResult.scannedFiles} ${t('source.files')} · ${searchResult.elapsedMs}ms`),
                searchResult.results.length === 0 ? h('p', { className: 'ms2-hint' }, t('source.searchEmpty')) : searchResult.results.map((result) => h('button', {
                  key: `${result.path}:${result.line}`, type: 'button', className: 'ms2-sourceResult', onClick: () => openFile(result.path, result.line),
                }, h('code', null, `${result.path}:${result.line}`), h('span', null, result.text))),
              )
              : treeLoading ? h('p', { className: 'ms2-hint' }, t('source.loading'))
                : entries.length === 0 ? h('p', { className: 'ms2-hint' }, t('source.empty'))
                  : entries.map((entry) => h('button', {
                    key: entry.path, type: 'button', className: 'ms2-sourceRow', onClick: () => entry.kind === 'dir' ? loadTree(entry.path) : openFile(entry.path),
                  }, h(Icon, { name: entry.kind === 'dir' ? 'folder' : 'docs', size: 14 }), h('span', { title: entry.path }, entry.name))),
          ),
          h('div', { className: 'ms2-sourceViewer' },
            doc ? h(React.Fragment, null,
              h('div', { className: 'ms2-sourceViewerHead' },
                h('code', { title: doc.path }, doc.path),
                h('span', { className: 'ms2-pill muted' }, doc.binary ? 'binary' : `${doc.lines} / ${doc.totalLines} ${t('source.lines')}`),
                doc.binary ? null : h('button', { type: 'button', className: 'ms2-btn tiny', disabled: doc.eof, onClick: loadMore }, t('source.loadMore')),
              ),
              doc.binary ? h('p', { className: 'ms2-hint' }, t('source.binary'))
                : h('pre', { className: 'ms2-pre ms2-sourceCode' }, doc.text.split('\n').map((line, index) => `${doc.offset + index}: ${line}`).join('\n')),
              doc.truncatedFile ? h('p', { className: 'ms2-hint' }, t('source.truncated')) : null,
            ) : h(Empty, { t }, t('source.browse')),
          ),
        ),
      )
    }


    function ProjectSettingsCard({ t, project, onSave }) {
      const [library, setLibrary] = useState(project.library || 'none')
      const [dependencies, setDependencies] = useState(project.externalDependencies || [])
      const [dependencyInput, setDependencyInput] = useState('')
      const [busy, setBusy] = useState(false)
      const [message, setMessage] = useState(null)
      useEffect(() => {
        setLibrary(project.library || 'none')
        setDependencies(project.externalDependencies || [])
        setMessage(null)
      }, [project.root, project.library, project.externalDependencies])
      // Every change writes the mod manifest right away: the dependency list is a
      // property of the project file, not of a form the author can forget to save.
      const persist = async (nextLibrary, nextDependencies, statusKey) => {
        setBusy(true)
        setMessage(null)
        try {
          await onSave({ library: nextLibrary, externalDependencies: nextDependencies })
          setMessage({ text: t(statusKey || 'overview.settingsSaved') })
        } catch (error) {
          setMessage({ error: true, text: error.message })
        } finally {
          setBusy(false)
        }
      }
      const changeLibrary = (nextLibrary) => {
        setLibrary(nextLibrary)
        persist(nextLibrary, dependencies, 'overview.manifestSynced')
      }
      const addDependency = () => {
        const id = dependencyInput.trim()
        if (!id) return
        if (!/^[A-Za-z0-9_.-]{1,80}$/.test(id)) {
          setMessage({ error: true, text: t('overview.invalidDependency') || id })
          return
        }
        if (dependencies.some((entry) => entry.toLowerCase() === id.toLowerCase())) return
        const next = [...dependencies, id]
        setDependencies(next)
        setDependencyInput('')
        persist(library, next, 'overview.manifestSynced')
      }
      const removeDependency = (id) => {
        const next = dependencies.filter((entry) => entry !== id)
        setDependencies(next)
        persist(library, next, 'overview.manifestSynced')
      }
      const save = async () => persist(library, dependencies, 'overview.settingsSaved')
      const frameworkId = library === 'base' ? 'BaseLib' : library === 'ritsu' ? 'STS2-RitsuLib' : null
      const frameworkMissing = Boolean(frameworkId) && !(project.dependencies || []).some((dep) => String(dep.id || dep).toLowerCase() === frameworkId.toLowerCase())
      const detected = project.libraryDetected || 'none'
      return h('section', { className: 'ms2-card ms2-projectSettings' },
        h('h3', null, h(Icon, { name: 'folder', size: 15 }), t('overview.library')),
        h('div', { className: 'ms2-fields' },
          h(FieldRow, { label: t('overview.library') }, h(SelectInput, {
            value: library,
            disabled: busy,
            options: ['none', 'base', 'ritsu'],
            labels: { none: t('overview.libraryNone'), base: t('overview.libraryBase'), ritsu: t('overview.libraryRitsu') },
            onChange: (event) => changeLibrary(event.target.value),
          })),
          h('p', { className: 'ms2-hint' }, `${t('overview.detected')}: ${detected === 'base' ? 'BaseLib' : detected === 'ritsu' ? 'RitsuLib' : t('overview.libraryNone')} · ${project.librarySource === 'manual' ? t('overview.libraryManual') : t('overview.libraryAuto')}`),
        ),
        h('p', { className: 'ms2-hint' }, t('overview.autoWriteHint')),
        library === 'none' ? h('p', { className: 'ms2-hint' }, t('overview.vanillaHint')) : null,
        frameworkMissing ? h('p', { className: 'ms2-hint ms2-warnText' }, t('overview.frameworkMissing')) : null,
        h('div', { className: 'ms2-section' },
          h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'package', size: 15 }), t('overview.externalDependencies')),
          h('div', { className: 'ms2-pills' }, dependencies.length
            ? dependencies.map((id) => h('span', { key: id, className: 'ms2-pill' }, id,
              h('button', { type: 'button', className: 'ms2-iconBtn', title: t('collection.delete'), onClick: () => removeDependency(id) }, h(Icon, { name: 'close', size: 11 })),
            ))
            : h('span', { className: 'ms2-hint' }, '—')),
          h('div', { className: 'ms2-actionsRow' },
            h(TextInput, { value: dependencyInput, placeholder: t('overview.dependencyPlaceholder'), onChange: (event) => setDependencyInput(event.target.value), onKeyDown: (event) => { if (event.key === 'Enter') addDependency() } }),
            h('button', { type: 'button', className: 'ms2-btn tiny', disabled: busy, onClick: addDependency }, h(Icon, { name: 'plus', size: 12 }), t('overview.addDependency')),
          ),
          h('p', { className: 'ms2-hint' }, t('overview.externalHint')),
        ),
        h('div', { className: 'ms2-actionsRow' },
          h('button', { type: 'button', className: 'ms2-btn', disabled: busy, onClick: save }, h(Icon, { name: 'save', size: 14 }), t('overview.rewriteManifest')),
        ),
        message ? h('p', { className: message.error ? 'ms2-errorText' : 'ms2-hint' }, message.text) : null,
      )
    }

    function OverviewPage({ t, state, drafts, onSaveSettings, onCreateEnum, onCompile, compiling }) {
      const project = state.project || {}
      const scan = state.scan || {}
      const counts = scan.counts || {}
      const modJson = project.modJson || {}
      const [quickBusy, setQuickBusy] = useState(false)
      const [quickMessage, setQuickMessage] = useState(null)
      const [docPreview, setDocPreview] = useState(null)

      const quick = async (action, payload, label) => {
        setQuickBusy(true)
        setQuickMessage(null)
        try {
          const result = await api(action, payload)
          setQuickMessage(`${label}: ${result.file || (result.files ? result.files.length + ' file(s)' : 'ok')}`)
        } catch (err) {
          setQuickMessage(`${label}: ${err.message}`)
        } finally {
          setQuickBusy(false)
        }
      }
      const fillLocalization = () => quick('localize', { drafts }, t('quick.localize'))
      const createEnum = () => onCreateEnum?.()
      const translateLocalization = async () => {
        setQuickBusy(true)
        setQuickMessage(t('quick.translating'))
        try {
          const result = await api('translate-localization', { overwrite: false })
          setQuickMessage(`${t('quick.translate')}: ${fill(t('quick.translateDone'), { translated: result.translated, skipped: result.skipped, failed: result.failed })}`)
        } catch (err) {
          setQuickMessage(`${t('quick.translate')}: ${err.message}`)
        } finally {
          setQuickBusy(false)
        }
      }
      const openDoc = async (relative) => {
        try {
          const result = await api('read-doc', { path: relative })
          setDocPreview({ path: relative, text: result.unsupported ? t('design.unsupported') : result.text })
        } catch (err) {
          setQuickMessage(err.message)
        }
      }
      const hasEntry = (scan.items || []).some((item) => (item.attributes || []).some((attr) => attr.includes('ModInitializer')))

      const statRows = [
        ['cards', project.cards?.length || 0, drafts.cards?.length || 0, '#8d7bff', 'cards'],
        ['powers', project.powers?.length || 0, drafts.powers?.length || 0, '#45b7d1', 'power'],
        ['relics', project.relics?.length || 0, drafts.relics?.length || 0, '#f2b84b', 'relic'],
        ['potions', project.potions?.length || 0, drafts.potions?.length || 0, '#d96b9b', 'potion'],
        ['events', project.events?.length || 0, drafts.events?.length || 0, '#7fc98b', 'event'],
        ['enchantments', project.enchantments?.length || 0, drafts.enchantments?.length || 0, '#b78ce8', 'enchant'],
      ]
      const draftCounts = [
        ['character', drafts.character ? 1 : 0],
        ['design', (drafts.design || []).length],
        ['cards', drafts.cards.length],
        ['powers', drafts.powers.length],
        ['relics', drafts.relics.length],
        ['potions', drafts.potions.length],
        ['events', drafts.events.length],
        ['enchantments', drafts.enchantments.length],
      ]
      const rows = [
        [t('overview.id'), project.modId || '—'],
        [t('overview.namespace'), project.namespace || '—'],
        [t('overview.library'), project.library === 'base' ? 'BaseLib' : project.library === 'ritsu' ? 'RitsuLib' : t('overview.libraryNone')],
        [t('overview.frames'), project.frameSource === 'source-area' ? t('overview.framesSource') : t('overview.framesBundled')],
        [t('overview.cardBase'), project.cardBase || '—'],
        [t('overview.pools'), [project.cardPool, project.relicPool, project.potionPool].filter(Boolean).join(' / ') || '—'],
        [t('overview.localization'), String((project.localizationFiles || []).length)],
        [t('overview.csproj'), project.csproj || '—'],
        [t('overview.keyStructures'), String(project.keyStructures ?? 0)],
        [t('overview.dependencies'), (project.dependencies || []).map((dep) => dep.id || dep).join(', ') || '—'],
      ]
      const heroCharacter = (project.characters || [])[0]
      const heroBackground = heroCharacter?.backgroundImage
      const heroStyle = heroBackground
        ? {
            backgroundImage: `linear-gradient(90deg, rgba(9,11,17,.94) 0%, rgba(9,11,17,.72) 52%, rgba(9,11,17,.35) 100%), url("${assetUrl(heroBackground)}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }
        : undefined
      return h('div', { className: 'ms2-page ms2-scroll ms2-overview' },
        h('section', { className: `ms2-hero${heroBackground ? ' has-bg' : ''}`, style: heroStyle },
          h('div', { className: 'ms2-heroGlow' }),
          h('div', { className: 'ms2-heroText' },
            h('span', { className: 'ms2-kicker' }, h(Icon, { name: 'wand', size: 14 }), t('overview.heroKicker')),
            h('h2', null, project.modName || project.modId || t('title')),
            h('p', null, t('overview.heroBody')),
            h('div', { className: 'ms2-heroMeta' },
              h('span', { className: 'ms2-pill' }, project.library === 'base' ? 'BaseLib' : project.library === 'ritsu' ? 'RitsuLib' : t('overview.libraryNone')),
              h('span', { className: 'ms2-pill muted' }, project.modId || '—'),
              h('span', { className: 'ms2-pill muted' }, `${scan.filesScanned ?? 0} files`),
            ),
          ),
          h('div', { className: 'ms2-heroArt' }, h(Icon, { name: 'cards', size: 92 })),
        ),
        h('div', { className: 'ms2-statGrid' }, statRows.map(([kind, code, draft, color, icon]) => h('div', { key: kind, className: 'ms2-statCard', style: { '--stat-color': color } },
          h('span', { className: 'ms2-statIcon', style: { color } }, h(Icon, { name: icon, size: 18 })),
          h('strong', null, String(code + draft)),
          h('span', { className: 'ms2-statLabel' }, t(`tab.${kind}`)),
          h('span', { className: 'ms2-statSub' }, `${code} ${t('overview.implemented')} · ${draft} ${t('overview.drafts')}`),
        ))),
        h(ProjectSettingsCard, { t, project, onSave: onSaveSettings }),
        h('div', { className: 'ms2-overviewGrid' },
          h('section', { className: 'ms2-card ms2-modList' },
            h('h3', null, h(Icon, { name: 'folder', size: 15 }), t('overview.mod')),
            rows.map(([label, value]) => h('div', { className: 'ms2-kv', key: label }, h('span', null, label), h('code', { title: String(value) }, String(value)))),
            modJson.description ? h('p', { className: 'ms2-hint' }, modJson.description) : null,
            h('p', { className: 'ms2-hint' }, `${t('overview.entry')}: ${hasEntry ? t('overview.entryFound') : t('overview.entryMissing')}`),
          ),
          h('section', { className: 'ms2-card' },
            h('h3', null, h(Icon, { name: 'gauge', size: 15 }), t('overview.drafts')),
            draftCounts.map(([kind, count]) => h('div', { className: 'ms2-kv', key: kind }, h('span', null, t(`tab.${kind}`)), h('strong', null, String(count)))),
          ),
          h('section', { className: 'ms2-card' },
            h('h3', null, h(Icon, { name: 'code', size: 15 }), t('overview.scan')),
            h('div', { className: 'ms2-kv' }, h('span', null, 'files'), h('strong', null, String(scan.filesScanned ?? 0))),
            CODE_KINDS.map((kind) => h('div', { className: 'ms2-kv', key: kind }, h('span', null, codeKindLabel(t, kind)), h('strong', null, String(counts[kind] ?? 0)))),
          ),
          h('section', { className: 'ms2-card' },
            h('h3', null, h(Icon, { name: 'refresh', size: 15 }), t('overview.lastSync')),
            state.lastSync
              ? h('div', null,
                h('p', { className: 'ms2-hint' }, formatTime(state.lastSync.at)),
                h('div', { className: 'ms2-kv' }, h('span', null, t('sync.written')), h('strong', null, String(state.lastSync.written?.length ?? 0))),
                h('div', { className: 'ms2-kv' }, h('span', null, t('sync.updated')), h('strong', null, String(state.lastSync.updated?.length ?? 0))),
                h('div', { className: 'ms2-kv' }, h('span', null, t('sync.conflicts')), h('strong', null, String(state.lastSync.conflicts?.length ?? 0))),
              )
              : h('p', { className: 'ms2-hint' }, t('overview.noLastSync')),
          ),
          h('section', { className: 'ms2-card ms2-quick' },
            h('h3', null, h(Icon, { name: 'sparkles', size: 15 }), t('quick.title')),
            h('p', { className: 'ms2-hint' }, t('overview.quickHint')),
            h('div', { className: 'ms2-actionsRow' },
              h('button', { type: 'button', className: 'ms2-btn', disabled: quickBusy, onClick: fillLocalization }, h(Icon, { name: 'scroll', size: 14 }), t('quick.localize')),
              h('button', { type: 'button', className: 'ms2-btn', disabled: quickBusy, onClick: translateLocalization }, h(Icon, { name: 'download', size: 14 }), t('quick.translate')),
              h('button', { type: 'button', className: 'ms2-btn', disabled: quickBusy, onClick: createEnum }, h(Icon, { name: 'code', size: 14 }), t('quick.enum')),
            ),
            h('div', { className: 'ms2-compile' },
              h('h4', { className: 'ms2-quickSub' }, t('overview.compile')),
              h('p', { className: 'ms2-hint' }, t('overview.compileHint')),
              h('div', { className: 'ms2-actionsRow' },
                h('button', {
                  type: 'button', className: 'ms2-btn accent', disabled: compiling || !project.root,
                  onClick: () => onCompile?.(),
                }, h(Icon, { name: 'refresh', size: 14 }), compiling ? t('overview.compileRunning') : t('overview.compile')),
              ),
            ),
            quickMessage ? h('p', { className: 'ms2-hint' }, quickMessage) : null,
            h('h4', { className: 'ms2-quickSub' }, t('quick.docs')),
            (project.docs || []).length === 0
              ? h('p', { className: 'ms2-hint' }, t('quick.docEmpty'))
              : (project.docs || []).slice(0, 12).map((doc) => h('button', {
                key: doc.path,
                type: 'button',
                className: 'ms2-docLink',
                title: doc.path,
                onClick: () => openDoc(doc.path),
              }, h(Icon, { name: 'docs', size: 13 }), `${doc.name}  ·  ${Math.round(doc.size / 1024)} KB`)),
            docPreview ? h('div', { className: 'ms2-docPreview' }, h('strong', null, docPreview.path), h('pre', { className: 'ms2-pre' }, docPreview.text)) : null,
          ),
        ),
      )
    }

    /* ------------------------------------------------------------------ */
    /* Design                                                             */
    /* ------------------------------------------------------------------ */

    function DesignPage({ t, docs, project, drafts, onChange, onImported }) {
      const [selected, setSelected] = useState(null)
      const [preview, setPreview] = useState(false)
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState(null)
      const [externalPath, setExternalPath] = useState('')
      const [parseResult, setParseResult] = useState(null)
      const [selectedCandidates, setSelectedCandidates] = useState(() => new Set())
      const [parseBusy, setParseBusy] = useState(false)
      const [parseNotice, setParseNotice] = useState(null)
      const [generation, setGeneration] = useState(null)
      const [showDocs, setShowDocs] = useState(true)
      const [showConcept, setShowConcept] = useState(false)
      const [concept, setConcept] = useState(null)
      const [conceptBusy, setConceptBusy] = useState(false)
      const [conceptNotice, setConceptNotice] = useState(null)
      useEffect(() => {
        let cancelled = false
        setConcept(null)
        setConceptNotice(null)
        api('concept').then((result) => { if (!cancelled) setConcept(result.concept || null) }).catch(() => {})
        return () => { cancelled = true }
      }, [project?.root])
      const useAsConcept = async (path, title) => {
        if (!path || conceptBusy) return
        setConceptBusy(true)
        setConceptNotice(null)
        try {
          const result = await api('save-concept', { path, title })
          setConcept(result.concept || null)
          setConceptNotice(fill(t('concept.saved'), { n: result.concept?.revision ?? 1 }))
        } catch (err) {
          setConceptNotice(err.message)
        } finally {
          setConceptBusy(false)
        }
      }
      const refreshConcept = () => { if (concept?.sourcePath) useAsConcept(concept.sourcePath, concept.title) }
      const removeConcept = async () => {
        if (conceptBusy) return
        setConceptBusy(true)
        setConceptNotice(null)
        try {
          await api('clear-concept')
          setConcept(null)
          setConceptNotice(t('concept.removed'))
        } catch (err) {
          setConceptNotice(err.message)
        } finally {
          setConceptBusy(false)
        }
      }
      useEffect(() => {
        if (selected && !docs.some((doc) => doc.uid === selected)) setSelected(null)
      }, [docs, selected])
      useEffect(() => {
        if (!selected && docs.length > 0) setSelected(docs[0].uid)
      }, [docs, selected])
      useEffect(() => {
        setParseResult(null); setGeneration(null); setParseNotice(null)
      }, [selected])
      const current = docs.find((doc) => doc.uid === selected) || null
      const add = (kind) => {
        const doc = kind === 'baseline' ? baselineDoc(drafts, project) : designTemplate(kind)
        onChange([doc, ...docs])
        setSelected(doc.uid)
        setPreview(false)
      }
      const update = (patch) => {
        if (!current) return
        const now = new Date().toISOString()
        onChange(docs.map((doc) => doc.uid === current.uid ? { ...doc, ...patch, updatedAt: now } : doc))
      }
      const remove = () => {
        if (!current) return
        onChange(docs.filter((doc) => doc.uid !== current.uid))
        setSelected(null)
      }
      const duplicate = () => {
        if (!current) return
        const copy = { ...current, uid: uid(), title: `${current.title} 副本`, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
        onChange([copy, ...docs])
        setSelected(copy.uid)
      }
      const parseCurrent = async () => {
        if (!current || parseBusy) return
        setParseBusy(true)
        setParseNotice(null)
        try {
          const result = await api('parse-design', { text: current.content || '', path: current.sourcePath || '' })
          setParseResult(result)
          setSelectedCandidates(new Set((result.candidates || []).map((candidate) => candidate.id)))
          setGeneration(null)
          if ((result.candidates || []).length === 0) setParseNotice(t('design.parseEmpty'))
        } catch (err) {
          setParseNotice(err.message)
        } finally {
          setParseBusy(false)
        }
      }
      const importSelected = async () => {
        if (!parseResult || parseBusy) return
        const candidates = (parseResult.candidates || []).filter((candidate) => selectedCandidates.has(candidate.id))
        if (candidates.length === 0) {
          setParseNotice(t('design.parseNoneSelected'))
          return
        }
        setParseBusy(true)
        setParseNotice(null)
        try {
          const result = await onImported(candidates)
          setParseNotice(fill(t('design.parseImported'), { count: result.imported?.length ?? 0, skipped: result.skipped?.length ?? 0 }))
          setParseResult(null)
          setGeneration(null)
        } catch (err) {
          setParseNotice(err.message)
        } finally {
          setParseBusy(false)
        }
      }
      const previewGeneration = async () => {
        if (parseBusy) return
        setParseBusy(true)
        setParseNotice(null)
        try {
          const result = await api('preview-generation', { drafts, includeContent: false })
          setGeneration(result)
        } catch (err) {
          setParseNotice(err.message)
        } finally {
          setParseBusy(false)
        }
      }
      const toggleCandidate = (id) => {
        setSelectedCandidates((previous) => {
          const next = new Set(previous)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }
      const allCandidates = parseResult?.candidates || []
      const allSelected = allCandidates.length > 0 && allCandidates.every((candidate) => selectedCandidates.has(candidate.id))
      const importDoc = async (doc, mode) => {
        setBusy(true)
        setNotice(null)
        try {
          const result = await api('read-doc', { path: doc.path })
          const base = mode === 'append' ? current : null
          if (!base && mode === 'append') throw new Error(t('design.currentDocMissing'))
          const now = new Date().toISOString()
          if (result.unsupported) {
            const reference = {
              uid: uid(), title: doc.name.replace(/\.[^.]+$/, ''), kind: 'other', version: '0.1.0', status: 'draft',
              content: `# ${doc.name}\n\n> ${t('design.referenceHint')}\n\n- ${t('design.source')}: ${doc.path}\n- ${Math.round((result.size || doc.size || 0) / 1024)} KB`,
              acceptance: '', sourcePath: doc.path, createdAt: now, updatedAt: now,
            }
            onChange((latest) => [reference, ...latest])
            setSelected(reference.uid)
            setNotice(`${t('design.imported')}: ${doc.name}`)
            return
          }
          const text = result.text || ''
          const heading = /^#\s+(.+)$/m.exec(text)?.[1]?.trim()
          if (base) {
            onChange((latest) => latest.map((entry) => entry.uid === base.uid ? { ...entry, content: `${entry.content || ''}\n\n---\n\n${text}`, sourcePath: doc.path, updatedAt: now } : entry))
          } else {
            const created = {
              uid: uid(), title: heading || doc.name.replace(/\.[^.]+$/, ''), kind: 'other', version: '0.1.0', status: 'draft',
              content: text, acceptance: '', sourcePath: doc.path, createdAt: now, updatedAt: now,
            }
            onChange((latest) => [created, ...latest])
            setSelected(created.uid)
          }
          setPreview(false)
          setNotice(`${t('design.imported')}: ${doc.name}`)
        } catch (err) {
          setNotice(err.message)
        } finally {
          setBusy(false)
        }
      }
      const importExternal = async (referenceOnly) => {
        const target = externalPath.trim()
        if (!target) return
        setBusy(true)
        setNotice(null)
        try {
          const result = await api('read-external-doc', { path: target })
          const now = new Date().toISOString()
          if (result.unsupported || referenceOnly) {
            const reference = {
              uid: uid(), title: result.name.replace(/\.[^.]+$/, ''), kind: 'other', version: '0.1.0', status: 'draft',
              content: `# ${result.name}\n\n> ${t('design.referenceHint')}\n\n- ${t('design.source')}: ${result.path}\n- ${Math.round((result.size || 0) / 1024)} KB`,
              acceptance: '', sourcePath: result.path, createdAt: now, updatedAt: now,
            }
            onChange((latest) => [reference, ...latest])
            setSelected(reference.uid)
          } else {
            const heading = /^#\s+(.+)$/m.exec(result.text || '')?.[1]?.trim()
            const created = {
              uid: uid(), title: heading || result.name.replace(/\.[^.]+$/, ''), kind: 'other', version: '0.1.0', status: 'draft',
              content: result.text || '', acceptance: '', sourcePath: result.path, createdAt: now, updatedAt: now,
            }
            onChange((latest) => [created, ...latest])
            setSelected(created.uid)
          }
          setPreview(false)
          setNotice(`${t('design.imported')}: ${result.name}`)
          setExternalPath('')
        } catch (err) {
          setNotice(err.message)
        } finally {
          setBusy(false)
        }
      }
      return h('div', { className: 'ms2-page' },
        h(PageHeader, {
          t,
          title: t('design.title'),
          hint: t('design.desc'),
          actions: h('div', { className: 'ms2-actionsRow' },
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: () => add('overview') }, h(Icon, { name: 'plus', size: 14 }), t('design.create')),
            h('button', { type: 'button', className: 'ms2-btn', onClick: parseCurrent, disabled: parseBusy || !current }, h(Icon, { name: 'wand', size: 14 }), t('design.parse')),
            h('button', { type: 'button', className: 'ms2-btn', onClick: () => add('legality') }, '合法性'),
            h('button', { type: 'button', className: 'ms2-btn', onClick: () => add('baseline') }, h(Icon, { name: 'gauge', size: 14 }), t('design.baseline')),
          ),
        }),
        h('div', { className: 'ms2-designDocs' },
          h('div', { className: 'ms2-designDocsHead' },
            h('strong', null, h(Icon, { name: 'folder', size: 14 }), t('design.projectDocs')),
            h('span', { className: 'ms2-hint' }, t('design.importHint')),
            h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => setShowDocs((value) => !value) }, h(Icon, { name: showDocs ? 'chevron' : 'plus', size: 12 }), showDocs ? t('common.collapse') : t('common.expand')),
          ),
          showDocs ? h(React.Fragment, null,
          (project.docs || []).length === 0
            ? h('p', { className: 'ms2-hint' }, t('design.noDocs'))
            : h('div', { className: 'ms2-docChips' }, (project.docs || []).map((doc) => h('div', { key: doc.path, className: 'ms2-docChip' },
              h('div', { className: 'ms2-docChipMain' },
                h(Icon, { name: 'docs', size: 14 }),
                h('span', { title: doc.path }, doc.name),
                h('small', null, `${Math.round(doc.size / 1024)} KB`),
              ),
              h('div', { className: 'ms2-docChipActions' },
                /\.(md|markdown|txt)$/i.test(doc.path)
                  ? h('button', { type: 'button', className: 'ms2-btn tiny', disabled: busy, onClick: () => importDoc(doc, 'absorb') }, t('design.absorb'))
                  : null,
                /\.(md|markdown|txt)$/i.test(doc.path) && current
                  ? h('button', { type: 'button', className: 'ms2-btn tiny', disabled: busy, onClick: () => importDoc(doc, 'append') }, t('design.append'))
                  : null,
                !/\.(md|markdown|txt)$/i.test(doc.path)
                  ? h('button', { type: 'button', className: 'ms2-btn tiny', disabled: busy, onClick: () => importDoc(doc, 'absorb') }, t('design.reference'))
                  : null,
                h('button', { type: 'button', className: 'ms2-btn tiny', disabled: conceptBusy, onClick: () => useAsConcept(doc.path, doc.name.replace(/\.[^.]+$/, '')) }, h(Icon, { name: 'book', size: 12 }), t('concept.use')),
              ),
            ))),
          h('div', { className: 'ms2-externalDoc' },
            h(Icon, { name: 'link', size: 14 }),
            h('input', {
              className: 'ms2-input',
              value: externalPath,
              placeholder: t('design.externalPlaceholder'),
              onChange: (event) => setExternalPath(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Enter') importExternal(false) },
            }),
            h('button', { type: 'button', className: 'ms2-btn tiny', disabled: busy || !externalPath.trim(), onClick: () => importExternal(false) }, t('design.absorbExternal')),
            h('button', { type: 'button', className: 'ms2-btn tiny', disabled: busy || !externalPath.trim(), onClick: () => importExternal(true) }, t('design.referenceExternal')),
            h('button', { type: 'button', className: 'ms2-btn tiny', disabled: conceptBusy || !externalPath.trim(), onClick: () => useAsConcept(externalPath.trim()) }, t('concept.use')),
          ),
          notice ? h('p', { className: 'ms2-noticeInline' }, notice) : null,
          ) : null,
        ),
        h('section', { className: 'ms2-card ms2-concept' },
          h('div', { className: 'ms2-cardTitle' },
            h(Icon, { name: 'book', size: 16 }),
            t('concept.title'),
            concept ? h('span', { className: 'ms2-pill' }, fill(t('concept.revision'), { n: concept.revision })) : null,
            concept?.stale ? h('span', { className: 'ms2-pill warn' }, t('concept.stale')) : null,
            concept?.sourceMissing ? h('span', { className: 'ms2-pill warn' }, t('concept.sourceMissing')) : null,
            h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => setShowConcept((value) => !value) }, h(Icon, { name: showConcept ? 'chevron' : 'plus', size: 12 }), showConcept ? t('common.collapse') : t('common.expand')),
          ),
          showConcept ? h(React.Fragment, null,
          h('p', { className: 'ms2-hint' }, t('concept.advisory')),
          concept
            ? h('div', { className: 'ms2-conceptBody' },
              h('div', { className: 'ms2-conceptHead' },
                h('strong', null, concept.title),
                concept.brief?.philosophy
                  ? h('span', { className: 'ms2-pill muted' }, concept.brief.philosophy.mode === 'stated' ? t('concept.stated') : t('concept.derived'))
                  : null,
                concept.sourcePath ? h('span', { className: 'ms2-hint', title: concept.sourcePath }, `${t('concept.source')}: ${concept.sourceFormat || 'file'}`) : null,
              ),
              concept.brief?.philosophy?.summary ? h('p', { className: 'ms2-conceptSummary' }, concept.brief.philosophy.summary) : null,
              (concept.brief?.philosophy?.pillars || []).length
                ? h('div', { className: 'ms2-conceptPillars' }, concept.brief.philosophy.pillars.map((pillar, index) => h('div', { key: index, className: 'ms2-conceptPillar' },
                  h('strong', null, pillar.name || `${t('concept.pillars')} ${index + 1}`),
                  h('span', null, pillar.statement),
                )))
                : null,
              (concept.brief?.coreLoop || []).length
                ? h('div', null, h('h4', { className: 'ms2-conceptHead' }, t('concept.coreLoop')), h('ol', { className: 'ms2-conceptList' }, concept.brief.coreLoop.map((step, index) => h('li', { key: index }, step))))
                : null,
              (concept.brief?.resources || []).length
                ? h('div', { className: 'ms2-actionsRow' },
                  h('span', { className: 'ms2-hint' }, t('concept.resources')),
                  concept.brief.resources.map((resource) => h('span', { key: resource.name, className: 'ms2-pill muted' }, resource.name)))
                : null,
              (concept.brief?.philosophy?.principles || []).length
                ? h('div', null, h('h4', { className: 'ms2-conceptHead' }, t('concept.principles')), h('ul', { className: 'ms2-conceptList' }, concept.brief.philosophy.principles.map((principle, index) => h('li', { key: index }, principle.statement))))
                : null,
              (concept.brief?.philosophy?.nonGoals || []).length
                ? h('div', null, h('h4', { className: 'ms2-conceptHead' }, t('concept.nonGoals')), h('ul', { className: 'ms2-conceptList' }, concept.brief.philosophy.nonGoals.map((goal, index) => h('li', { key: index }, goal))))
                : null,
              (concept.brief?.openQuestions || []).length
                ? h('div', null, h('h4', { className: 'ms2-conceptHead' }, t('concept.open')), h('ul', { className: 'ms2-conceptList' }, concept.brief.openQuestions.slice(0, 6).map((question, index) => h('li', { key: index }, question))))
                : null,
              h('div', { className: 'ms2-actionsRow' },
                concept.sourcePath ? h('button', { type: 'button', className: 'ms2-btn tiny', disabled: conceptBusy, onClick: refreshConcept }, h(Icon, { name: 'refresh', size: 13 }), t('concept.refresh')) : null,
                h('button', { type: 'button', className: 'ms2-btn tiny danger', disabled: conceptBusy, onClick: removeConcept }, h(Icon, { name: 'trash', size: 13 }), t('concept.remove')),
              ),
            )
            : h('div', { className: 'ms2-conceptBody' },
              h('p', { className: 'ms2-hint' }, t('concept.empty')),
              h('p', { className: 'ms2-hint' }, t('concept.previewOnly')),
              current?.sourcePath
                ? h('button', { type: 'button', className: 'ms2-btn tiny', disabled: conceptBusy, onClick: () => useAsConcept(current.sourcePath, current.title) }, h(Icon, { name: 'book', size: 13 }), t('concept.use'))
                : null,
            ),
          conceptNotice ? h('p', { className: 'ms2-noticeInline' }, conceptNotice) : null,
          ) : null,
        ),
        parseResult ? h('div', { className: 'ms2-card ms2-parsePanel' },
          h('div', { className: 'ms2-cardTitle' },
            h(Icon, { name: 'wand', size: 16 }),
            t('design.parseResult'),
            h('span', { className: 'ms2-pill muted' }, `${allCandidates.length}`),
            h('span', { className: 'ms2-hint' }, t('design.parseReview')),
          ),
          h('div', { className: 'ms2-actionsRow' },
            h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => setSelectedCandidates(new Set(allSelected ? [] : allCandidates.map((candidate) => candidate.id))) }, allSelected ? t('design.parseClear') : t('design.parseAll')),
            h('button', { type: 'button', className: 'ms2-btn accent', disabled: parseBusy || selectedCandidates.size === 0, onClick: importSelected }, h(Icon, { name: 'download', size: 13 }), fill(t('design.parseImport'), { count: selectedCandidates.size })),
            h('button', { type: 'button', className: 'ms2-btn', disabled: parseBusy, onClick: previewGeneration }, h(Icon, { name: 'code', size: 13 }), t('design.parsePreview')),
            h('button', { type: 'button', className: 'ms2-btn', disabled: parseBusy, onClick: () => { setParseResult(null); setGeneration(null) } }, t('design.parseClose')),
          ),
          h('div', { className: 'ms2-parseList' }, allCandidates.map((candidate) => h('label', { key: candidate.id, className: `ms2-parseRow${selectedCandidates.has(candidate.id) ? ' is-selected' : ''}` },
            h('input', { type: 'checkbox', checked: selectedCandidates.has(candidate.id), onChange: () => toggleCandidate(candidate.id) }),
            h('div', { className: 'ms2-parseMain' },
              h('div', { className: 'ms2-parseHead' },
                h('strong', null, candidate.name),
                h('code', null, candidate.className),
                h('span', { className: 'ms2-kindBadge' }, designKindLabel(t, candidate.kind)),
                h('span', { className: 'ms2-pill muted' }, `${Math.round((candidate.confidence || 0) * 100)}%`),
              ),
              h('p', { className: 'ms2-hint' }, (candidate.effectSummary || []).join('；')),
              (candidate.warnings || []).length ? h('div', { className: 'ms2-parseWarnings' }, candidate.warnings.map((warning, index) => h('span', { key: index }, warning))) : null,
            ),
          ))),
          generation ? h('div', { className: 'ms2-parseGeneration' },
            h('div', { className: 'ms2-cardTitle' }, h(Icon, { name: 'code', size: 15 }), t('design.parseGeneration'), h('span', { className: 'ms2-pill muted' }, `${generation.totalGenerated || 0}`)),
            (generation.diagnostics || []).length ? h('div', { className: 'ms2-parseWarnings' }, generation.diagnostics.slice(0, 12).map((entry, index) => h('span', { key: index, className: `level-${entry.level}` }, `${entry.level} · ${entry.kind}: ${entry.message}`))) : null,
            h('pre', { className: 'ms2-pre' }, (generation.files || []).map((file) => `${file.path} (${file.bytes} B)`).join('\n') || t('sync.none')),
          ) : null,
        ) : null,
        parseNotice ? h('p', { className: 'ms2-noticeInline' }, parseNotice) : null,
        h('div', { className: 'ms2-split' },
          h('div', { className: 'ms2-list' },
            docs.length === 0
              ? h(Empty, { t }, t('design.empty'))
              : docs.map((doc) => h('button', {
                key: doc.uid,
                type: 'button',
                className: `ms2-row${doc.uid === selected ? ' is-selected' : ''}`,
                onClick: () => { setSelected(doc.uid); setPreview(false) },
              },
                h('span', { className: 'ms2-rowMain' },
                  h('span', { className: 'ms2-rowTitle' }, doc.title || '(untitled)'),
                  h('span', { className: 'ms2-rowSub' }, `${doc.kind || 'overview'} · ${doc.status || 'draft'}${doc.sourcePath ? ` · ${t('design.fromFile')}` : ''}`),
                ),
                h('span', { className: 'ms2-rowSummary' }, doc.updatedAt ? formatTime(doc.updatedAt) : ''),
              )),
          ),
          h('div', { className: 'ms2-editor' },
            current
              ? h('div', { className: 'ms2-form' },
                h('div', { className: 'ms2-fields' },
                  h(FieldRow, { label: t('field.docTitle') }, h(TextInput, { value: current.title || '', onChange: (event) => update({ title: event.target.value }) })),
                  h(FieldRow, { label: t('field.docVersion') }, h(TextInput, { value: current.version || '', onChange: (event) => update({ version: event.target.value }) })),
                  h(FieldRow, { label: t('field.docKind') }, h(SelectInput, { value: current.kind || 'overview', options: DESIGN_KINDS, onChange: (event) => update({ kind: event.target.value }) })),
                  h(FieldRow, { label: t('field.docStatus') }, h(SelectInput, { value: current.status || 'draft', options: DESIGN_STATUS, onChange: (event) => update({ status: event.target.value }) })),
                ),
                current.sourcePath ? h('p', { className: 'ms2-hint' }, `${t('design.source')}: ${current.sourcePath}`) : null,
                h('div', { className: 'ms2-docTools' },
                  h('button', { type: 'button', className: 'ms2-btn', onClick: () => setPreview((value) => !value) }, h(Icon, { name: 'eye', size: 14 }), preview ? t('design.edit') : t('design.preview')),
                  h('button', { type: 'button', className: 'ms2-btn', onClick: duplicate }, h(Icon, { name: 'copy', size: 14 }), t('design.duplicate')),
                  h('button', { type: 'button', className: 'ms2-btn danger', onClick: remove }, h(Icon, { name: 'trash', size: 14 }), t('design.delete')),
                ),
                preview
                  ? h('div', { className: 'ms2-docPreview' }, h(Markdown, { text: current.content || '' }))
                  : h('div', { className: 'ms2-designDocEditor' },
                    h(FieldRow, { label: t('field.docContent'), full: true },
                      h('textarea', { className: 'ms2-input ms2-textarea ms2-docText', rows: 10, value: current.content || '', onChange: (event) => update({ content: event.target.value }) }),
                    ),
                  ),
                h(FieldRow, { label: t('field.docAcceptance'), full: true },
                  h('textarea', { className: 'ms2-input ms2-textarea', rows: 4, value: current.acceptance || '', onChange: (event) => update({ acceptance: event.target.value }) }),
                ),
              )
              : h(Empty, { t }, t('design.select')),
          ),
        ),
      )
    }

    /* ------------------------------------------------------------------ */
    /* Character                                                          */
    /* ------------------------------------------------------------------ */

    function CharacterPage({ t, character, characters, project, onChange, onCreate, onSave, onLoad, onDeletePreset, onGenerate, onRescan, onDeleteCharacter, onGenerateFromDesign, state }) {
      // Prefer the project class that matches the active draft so a freshly
      // generated character shows up even when the project already had one.
      const projectCharacters = project.characters || []
      const projectCharacter = projectCharacters.find((entry) => character?.className && entry.className === character.className)
        || projectCharacters[0]
        || null
      const savedList = Array.isArray(characters) ? characters : []
      const savedEntry = savedList.find((entry) => entry.uid === character?.uid) || null
      const [expanded, setExpanded] = useState(false)
      const [confirmDelete, setConfirmDelete] = useState(false)
      const [deleting, setDeleting] = useState(false)
      const [deleteResult, setDeleteResult] = useState(null)
      const deleteTarget = projectCharacter || character || null
      const runDelete = async () => {
        if (!deleteTarget || !onDeleteCharacter) return
        setDeleting(true)
        const result = await onDeleteCharacter(deleteTarget.className)
        setDeleting(false)
        setConfirmDelete(false)
        setDeleteResult(result || { removed: {}, references: [] })
      }
      // Renaming the class also renames its generated pools, unless the author had
      // typed a pool name that is not the derived one.
      const update = (patch) => {
        const next = { ...character, ...patch }
        if (patch.className !== undefined) {
          const before = derivedPools(character?.className)
          const after = derivedPools(patch.className)
          for (const key of ['cardPool', 'relicPool', 'potionPool']) {
            if (!character?.[key] || character[key] === before[key]) next[key] = after[key]
          }
        }
        onChange(next)
      }
      const applyProject = () => {
        if (!projectCharacter) return
        const pools = derivedPools(projectCharacter.className)
        onChange({
          ...newCharacter(),
          className: projectCharacter.className,
          title: projectCharacter.title || projectCharacter.className,
          description: projectCharacter.description || '',
          maxHp: projectCharacter.maxHp ?? 80,
          startingGold: projectCharacter.startingGold ?? 99,
          gender: projectCharacter.gender || 'Neutral',
          cardPool: projectCharacter.cardPool || pools.cardPool,
          relicPool: projectCharacter.relicPool || pools.relicPool,
          potionPool: projectCharacter.potionPool || pools.potionPool,
        })
      }
      const colorStyle = projectCharacter?.nameColor
        ? { background: `rgb(${projectCharacter.nameColor.map((value) => Math.max(0, Math.min(255, Math.round(Number(value) * 255)))).join(',')})` }
        : undefined
      const nameStyle = projectCharacter?.nameColor
        ? { color: `rgb(${projectCharacter.nameColor.map((value) => Math.max(0, Math.min(255, Math.round(Number(value) * 255)))).join(',')})` }
        : undefined
      return h('div', { className: 'ms2-page ms2-scroll' },
        h(PageHeader, {
          t,
          title: t('character.title'),
          hint: t('character.desc'),
          actions: h('div', { className: 'ms2-actionsRow' },
            h('button', { type: 'button', className: 'ms2-btn', onClick: onCreate }, h(Icon, { name: 'plus', size: 14 }), t('character.create')),
            h(DesignGenButton, { t, kind: 'character', onGenerateFromDesign }),
            character ? h('button', { type: 'button', className: 'ms2-btn accent', onClick: onSave }, h(Icon, { name: 'save', size: 14 }), t('character.savePreset')) : null,
          ),
        }),
        !character ? h('p', { className: 'ms2-hint' }, t('character.defaultsHint')) : null,
        projectCharacter
          ? h('section', { className: 'ms2-charHero' },
            h('div', { className: 'ms2-charHeroGlow' }),
            h('div', { className: 'ms2-charHeroPortrait' },
              projectCharacter.image
                ? h('img', { src: assetUrl(projectCharacter.image), alt: '', onError: (event) => { event.currentTarget.style.display = 'none' } })
                : h(Icon, { name: 'user', size: 52 }),
            ),
            h('div', { className: 'ms2-charHeroBody' },
              h('span', { className: 'ms2-kicker' }, h(Icon, { name: 'user', size: 14 }), t('character.project')),
              h('h2', { style: nameStyle }, projectCharacter.title || projectCharacter.className),
              h('code', { className: 'ms2-charClass' }, projectCharacter.className),
              h('p', { className: 'ms2-charDesc' }, cleanGameText(projectCharacter.description) || t('character.projectHint')),
              h('div', { className: 'ms2-charStats' },
                h('div', { className: 'ms2-charStat' }, h('span', null, t('field.maxHp')), h('strong', null, String(projectCharacter.maxHp ?? '—'))),
                h('div', { className: 'ms2-charStat' }, h('span', null, t('field.startingGold')), h('strong', null, String(projectCharacter.startingGold ?? '—'))),
                h('div', { className: 'ms2-charStat' }, h('span', null, t('field.gender')), h('strong', null, projectCharacter.gender || '—')),
                h('div', { className: 'ms2-charStat' }, h('span', null, t('character.startingCards')), h('strong', null, String(projectCharacter.startingCards?.length || 0))),
              ),
              h('div', { className: 'ms2-actionsRow' },
                h('button', { type: 'button', className: 'ms2-btn accent', onClick: applyProject }, h(Icon, { name: 'download', size: 14 }), character ? t('character.applyProject') : t('character.fromProject')),
                h('button', { type: 'button', className: 'ms2-btn', onClick: () => setExpanded((value) => !value) }, h(Icon, { name: expanded ? 'back' : 'chevron', size: 14 }), expanded ? t('character.collapse') : t('character.expand')),
                // Deleting acts on this project class, so it lives on the class card
                // rather than next to the preset buttons.
                onDeleteCharacter
                  ? h('button', {
                    type: 'button', className: 'ms2-btn danger',
                    onClick: () => { setDeleteResult(null); setConfirmDelete(true) },
                  }, h(Icon, { name: 'trash', size: 14 }), t('character.delete'))
                  : null,
                character ? h(StatusDot, { t, status: statusFor(state, 'character', character.className, true) }) : null,
              ),
            ),
          )
          : h('section', { className: 'ms2-card ms2-charEmpty' },
            h('div', { className: 'ms2-emptyIcon' }, h(Icon, { name: 'user', size: 26 })),
            h('h3', null, t('character.noProject')),
            h('p', { className: 'ms2-hint' }, t('character.projectHint')),
          ),
        expanded && projectCharacter ? h('section', { className: 'ms2-card ms2-charDetails' },
          h('div', { className: 'ms2-cardTitle' }, h(Icon, { name: 'docs', size: 16 }), t('character.details')),
          h('div', { className: 'ms2-charDetailGrid' },
            h('div', { className: 'ms2-kv' }, h('span', null, t('field.className')), h('code', null, projectCharacter.className)),
            h('div', { className: 'ms2-kv' }, h('span', null, 'namespace'), h('code', null, projectCharacter.namespace || '—')),
            h('div', { className: 'ms2-kv' }, h('span', null, 'base'), h('code', null, projectCharacter.base || '—')),
            h('div', { className: 'ms2-kv' }, h('span', null, t('card.sourceCode')), h('code', null, `${projectCharacter.file}:${projectCharacter.line}`)),
            h('div', { className: 'ms2-kv' }, h('span', null, t('field.cardPool')), h('code', null, projectCharacter.cardPool || '—')),
            h('div', { className: 'ms2-kv' }, h('span', null, t('field.relicPool')), h('code', null, projectCharacter.relicPool || '—')),
            h('div', { className: 'ms2-kv' }, h('span', null, t('field.potionPool')), h('code', null, projectCharacter.potionPool || '—')),
            h('div', { className: 'ms2-kv' }, h('span', null, t('field.color')), h('span', { className: 'ms2-colorChip', style: colorStyle })),
            h('div', { className: 'ms2-kv' }, h('span', null, t('card.art')), h('code', null, projectCharacter.image || '—')),
            h('div', { className: 'ms2-kv' }, h('span', null, t('card.localization')), h('code', null, projectCharacter.localizationKey || '—')),
          ),
          h('div', { className: 'ms2-charCollections' },
            h('div', null,
              h('span', { className: 'ms2-label' }, t('character.startingCards')),
              h('div', { className: 'ms2-pills' }, (projectCharacter.startingCardCounts?.length || projectCharacter.startingCards || []).length
                ? (projectCharacter.startingCardCounts || (projectCharacter.startingCards || []).map((name) => ({ name, count: 1 }))).map((entry) => h('span', { key: entry.name, className: 'ms2-pill muted' }, `${entry.name}${entry.count > 1 ? ` ×${entry.count}` : ''}`))
                : h('span', { className: 'ms2-hint' }, t('character.none'))),
            ),
            h('div', null,
              h('span', { className: 'ms2-label' }, t('character.startingRelics')),
              h('div', { className: 'ms2-pills' }, (projectCharacter.startingRelicCounts?.length || projectCharacter.startingRelics || []).length
                ? (projectCharacter.startingRelicCounts || (projectCharacter.startingRelics || []).map((name) => ({ name, count: 1 }))).map((entry) => h('span', { key: entry.name, className: 'ms2-pill muted' }, `${entry.name}${entry.count > 1 ? ` ×${entry.count}` : ''}`))
                : h('span', { className: 'ms2-hint' }, t('character.none'))),
            ),
          ),
        ) : null,
        h('section', { className: 'ms2-card ms2-charSaved' },
          h('div', { className: 'ms2-cardTitle' }, h(Icon, { name: 'user', size: 16 }), t('character.savedList'), h('span', { className: 'ms2-pill muted' }, String(savedList.length)),
            h('button', { type: 'button', className: 'ms2-btn tiny', onClick: onRescan, title: t('character.detectHint') }, h(Icon, { name: 'refresh', size: 12 }), t('character.detect'))),
          savedList.length === 0
            ? h('p', { className: 'ms2-hint' }, t('character.savedNone'))
            : h('div', { className: 'ms2-savedList' }, savedList.map((entry) => h('div', { key: entry.uid, className: 'ms2-savedRow' },
              h('div', { className: 'ms2-savedMain' },
                h('strong', null, entry.title || entry.className),
                h('code', null, entry.className),
                h('span', { className: 'ms2-hint' }, `HP ${entry.maxHp ?? '—'} · ${entry.cardPool || '—'} · ${entry.relicPool || '—'}`),
              ),
              h('div', { className: 'ms2-savedActions' },
                h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => onLoad(entry) }, t('character.loadPreset')),
                h(GenerateButton, { t, kind: 'character', preset: entry, onGenerate }),
                h('button', { type: 'button', className: 'ms2-btn tiny danger', onClick: () => onDeletePreset(entry) }, h(Icon, { name: 'trash', size: 12 }), t('character.deletePreset')),
              ),
            ))),
        ),
        h('section', { className: 'ms2-card ms2-charPreset' },
          h('div', { className: 'ms2-cardTitle' }, h(Icon, { name: 'edit', size: 16 }), t('character.preset'), character ? h('span', { className: savedEntry ? 'ms2-pill' : 'ms2-pill warn' }, savedEntry ? t('character.saved') : t('character.unsaved')) : null),
          character
            ? h('div', { className: 'ms2-form' },
              h('div', { className: 'ms2-actionsRow' }, h(StatusDot, { t, status: statusFor(state, 'character', character.className, true) }), h('span', { className: 'ms2-hint' }, character.className)),
              h('div', { className: 'ms2-fields' },
                h(FieldRow, { label: t('field.className') }, h(TextInput, { value: character.className || '', onChange: (event) => update({ className: event.target.value }) })),
                h(FieldRow, { label: t('field.title') }, h(TextInput, { value: character.title || '', onChange: (event) => update({ title: event.target.value }) })),
                h(FieldRow, { label: t('field.maxHp') }, h(NumberInput, { value: character.maxHp ?? 80, onChange: (event) => update({ maxHp: Number(event.target.value) }) })),
                h(FieldRow, { label: t('field.startingGold') }, h(NumberInput, { value: character.startingGold ?? 99, onChange: (event) => update({ startingGold: Number(event.target.value) }) })),
                h(FieldRow, { label: t('field.gender') }, h(SelectInput, { value: character.gender || 'Neutral', options: GENDERS, onChange: (event) => update({ gender: event.target.value }) })),
                h(FieldRow, { label: t('field.color') }, h('input', { className: 'ms2-input ms2-color', type: 'color', value: character.color || '#8d7bff', onChange: (event) => update({ color: event.target.value }) })),
                h(FieldRow, { label: t('field.cardPool') }, h(TextInput, { value: character.cardPool || derivedPools(character.className).cardPool, placeholder: derivedPools(character.className).cardPool, onChange: (event) => update({ cardPool: event.target.value }) })),
                h(FieldRow, { label: t('field.relicPool') }, h(TextInput, { value: character.relicPool || derivedPools(character.className).relicPool, placeholder: derivedPools(character.className).relicPool, onChange: (event) => update({ relicPool: event.target.value }) })),
                h(FieldRow, { label: t('field.potionPool') }, h(TextInput, { value: character.potionPool || derivedPools(character.className).potionPool, placeholder: derivedPools(character.className).potionPool, onChange: (event) => update({ potionPool: event.target.value }) })),
                h(FieldRow, { label: t('field.description'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 3, value: character.description || '', onChange: (event) => update({ description: event.target.value }) })),
              ),
              h(Check, { label: t('field.enabled'), checked: character.enabled !== false, onChange: (value) => update({ enabled: value }) }),
            )
            : h(Empty, { t }, t('character.empty')),
        ),
        deleteResult ? h('section', { className: 'ms2-card' },
          h('div', { className: 'ms2-cardTitle' }, h(Icon, { name: 'alert', size: 16 }), t('character.deleteDone')),
          h('p', { className: 'ms2-hint' }, fill(t('console.deleteCharacter'), {
            character: deleteTarget?.className || '',
            pools: (deleteResult.removed?.pools || []).length,
            cards: (deleteResult.removed?.cards || []).length,
            relics: (deleteResult.removed?.relics || []).length,
            potions: (deleteResult.removed?.potions || []).length,
          })),
          (deleteResult.references || []).length
            ? h('div', null,
              h('span', { className: 'ms2-label' }, t('character.deleteReferences')),
              h('div', { className: 'ms2-pills' }, deleteResult.references.map((entry) => h('code', { key: `${entry.file}:${entry.line}` }, `${entry.file}:${entry.line}`))),
            )
            : null,
          // Hand-written class files are never deleted; say so, or the character
          // looks deleted until the next scan brings it back.
          (deleteResult.removed?.kept || []).length
            ? h('div', null,
              h('span', { className: 'ms2-label' }, t('character.deleteKept')),
              h('div', { className: 'ms2-pills' }, deleteResult.removed.kept.map((file) => h('code', { key: file }, file))),
            )
            : null,
          deleteResult.removed?.backup
            ? h('p', { className: 'ms2-hint' }, `${t('character.deleteBackup')} ${deleteResult.removed.backup}`)
            : null,
        ) : null,
        confirmDelete ? h(Modal, { title: t('character.delete'), onClose: () => { if (!deleting) setConfirmDelete(false) } },
          h(React.Fragment, null,
            h('p', { className: 'ms2-warnBanner' }, h(Icon, { name: 'alert', size: 16 }), t('character.deleteWarn')),
            h('p', { className: 'ms2-hint' }, t('character.deleteScope')),
            deleteTarget ? h('div', { className: 'ms2-kv' }, h('span', null, t('field.className')), h('code', null, deleteTarget.className)) : null,
            h('div', { className: 'ms2-modalActions' },
              h('button', { type: 'button', className: 'ms2-btn', disabled: deleting, onClick: () => setConfirmDelete(false) }, t('common.cancel')),
              h('button', { type: 'button', className: 'ms2-btn danger', disabled: deleting, onClick: runDelete }, h(Icon, { name: 'trash', size: 14 }), t('character.deleteConfirm')),
            ),
          ),
        ) : null,
      )
    }

    /* ------------------------------------------------------------------ */
    /* Cards                                                              */
    /* ------------------------------------------------------------------ */

    function cardDisplayCost(card, upgraded) {
      if (card.costX) return 'X'
      const value = Math.max(0, Number(card.cost) || 0) + (upgraded ? Number(card.costUpgrade) || 0 : 0)
      return String(Math.max(0, value))
    }

    function GameCard({ t, card, size = 'medium', status, upgraded = false, rich, showStatus = true, keywordIndex }) {
      const title = card.title || card.className || t('card.presetTitle')
      const type = card.type || (card.hasAttack ? 'Attack' : 'Skill')
      const art = card.imageExists === false ? '' : (card.image || card.portrait || '')
      const artSrc = art ? assetUrl(art) : defaultCardArtUrl()
      const cost = cardDisplayCost(card, upgraded)
      const customFrame = card.frame && /\.(png|jpe?g|webp|svg)$/i.test(card.frame) ? assetUrl(card.frame) : null
      const baseRich = richCardText(card, false)
      const upgradedRich = richCardText(card, true)
      const diff = useMemo(() => diffRichText(baseRich, upgradedRich), [baseRich, upgradedRich])
      const body = rich !== undefined ? rich : upgraded ? diff.upgraded : diff.base
      const groups = useMemo(() => cardKeywordGroups(card, upgraded, keywordIndex), [card, upgraded, keywordIndex])
      const bodyPlain = body.replace(/\[[^\]]*\]/g, '').replace(/⟦IMG:[^⟧]*⟧/g, '◆')
      const prefix = keywordLine(groups.prefix.filter((item) => !bodyPlain.includes(item.label)))
      const suffix = keywordLine(groups.suffix.filter((item) => !bodyPlain.includes(item.label)))
      const descriptionRef = useRef(null)
      useLayoutEffect(() => {
        const element = descriptionRef.current
        if (!element) return
        element.style.fontSize = ''
        const computed = Number.parseFloat(globalThis.getComputedStyle?.(element)?.fontSize || '0') || 12
        let fontSize = computed
        let guard = 0
        while (guard < 80) {
          const overflows = element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1
          if (!overflows || fontSize <= 8) break
          fontSize = Math.max(8, fontSize - 0.4)
          element.style.fontSize = `${fontSize}px`
          guard += 1
        }
      }, [card, upgraded, size, body, prefix, suffix])
      return h('div', { className: `ms2-gameCard is-${size} type-${type}`, 'data-rarity': card.rarity || 'Common' },
        h('div', { className: 'ms2-gameArt' },
          h('span', { className: 'ms2-gameArtLetter' }, (title || '?').slice(0, 1)),
          art ? h('img', { src: artSrc, alt: '', loading: 'lazy', onError: (event) => { event.currentTarget.onerror = null; event.currentTarget.src = defaultCardArtUrl() } }) : h('img', { src: artSrc, alt: '', loading: 'lazy', onError: (event) => { event.currentTarget.style.display = 'none' } }),
        ),
        h('img', { className: customFrame ? 'ms2-gameFrame frame-custom' : `ms2-gameFrame frame-${frameTypeFor(type, card.rarity)}`, src: customFrame || frameUrl(type, card.rarity), alt: '', 'aria-hidden': true, onError: (event) => { event.currentTarget.style.opacity = '0' } }),
        h('span', { className: 'ms2-gameCost', title: `${t('field.cost')}: ${cost}` }, cost),
        h('span', { className: 'ms2-gameRarityDot', title: rarityLabel(card.rarity) }),
        h('div', { className: 'ms2-gameBanner' }, h('span', { title }, title)),
        h('span', { className: 'ms2-gameTypeTag' }, typeLabel(type)),
        h('div', { className: 'ms2-gameDescription', ref: descriptionRef, title: bodyPlain },
          prefix ? h('span', { className: 'ms2-gameKeywordLine is-prefix' }, h(RichText, { text: prefix })) : null,
          h('span', { className: 'ms2-gameBody' }, body ? h(RichText, { text: body }) : t('card.descriptionHint')),
          suffix ? h('span', { className: 'ms2-gameKeywordLine is-suffix' }, h(RichText, { text: suffix })) : null,
        ),
        showStatus && status ? h('div', { className: 'ms2-gameStatus' }, h(StatusDot, { t, status, compact: true })) : null,
      )
    }

    function CardTile({ t, card, selected, onClick, status, upgraded, keywordIndex }) {
      return h('button', { type: 'button', className: `ms2-cardTile${selected ? ' is-selected' : ''}`, onClick, 'data-rarity': card.rarity || 'Common', title: card.title || card.className },
        h(GameCard, { t, card, status, upgraded, keywordIndex, size: card.__size || 'medium' }),
      )
    }

    function CardViewTile({ t, card, selected, onClick, status, upgraded, keywordIndex, size }) {
      return h('button', { type: 'button', className: `ms2-cardTile${selected ? ' is-selected' : ''}`, onClick, 'data-rarity': card.rarity || 'Common', title: card.title || card.className },
        h(GameCard, { t, card, status, upgraded, keywordIndex, size }),
      )
    }

    function CardListTile({ t, card, selected, onClick, status, upgraded, keywordIndex }) {
      const title = card.title || card.className
      const groups = cardKeywordGroups(card, upgraded, keywordIndex)
      const description = stripKeywordLines(plainCardText(card, upgraded), groups)
      const art = card.imageExists === false ? '' : (card.image || card.portrait || '')
      return h('button', { type: 'button', className: `ms2-cardListRow${selected ? ' is-selected' : ''}`, onClick, title, 'data-rarity': card.rarity || 'Common' },
        h('div', { className: 'ms2-cardListArt' },
          h('img', { src: art ? assetUrl(art) : defaultCardArtUrl(), alt: '', loading: 'lazy', onError: (event) => { event.currentTarget.onerror = null; event.currentTarget.src = defaultCardArtUrl() } }),
        ),
        h('div', { className: 'ms2-cardListMain' },
          h('div', { className: 'ms2-cardListTop' },
            h('strong', null, title),
            h('span', { className: 'ms2-pill cost' }, `${cardDisplayCost(card, upgraded)} 费`),
            h('span', { className: 'ms2-pill muted' }, typeLabel(card.type)),
            h('span', { className: 'ms2-pill muted' }, rarityLabel(card.rarity)),
            groups.items.length > 0 ? h('span', { className: 'ms2-cardListKeywords' }, groups.items.map((item) => h('span', { key: item.ref, className: `ms2-keyword is-${item.position}${item.change ? ` is-${item.change}` : ''}`, title: cleanGameText(item.description) }, item.label))) : null,
          ),
          h('p', { className: 'ms2-cardListDesc', title: description }, description || t('card.descriptionHint')),
        ),
        h(StatusDot, { t, status }),
      )
    }

    function CardPreview({ t, card, upgraded, keywordIndex }) {
      return h('div', { className: 'ms2-cardPreviewWrap' },
        h(GameCard, { t, card, size: 'large', upgraded, keywordIndex }),
        h('span', { className: 'ms2-previewLabel' }, t('card.preview')),
      )
    }

    function CardPresetForm({ t, draft, setDraft, project, images, settings, onSettings, onSave, onCancel, editing, keywordIndex, keywords, variables, tips, powers, onNewKeyword, onNewVariable, onNewTip, onNewPower }) {
      const generated = generateCardDescription(draft)
      const description = draft.descriptionManual ? draft.description : generated
      const set = (patch) => setDraft({ ...draft, ...patch })
      const [picker, setPicker] = useState(null)
      const [previewUpgraded, setPreviewUpgraded] = useState(false)
      const [semanticText, setSemanticText] = useState(() => semanticEffectsToText(draft.semanticEffects))
      useEffect(() => { setSemanticText(semanticEffectsToText(draft.semanticEffects)) }, [draft.uid])
      const powerOptions = useMemo(() => {
        const names = new Set(COMMON_POWERS)
        for (const power of project.powers || []) names.add(power.className)
        for (const power of powers || []) names.add(power.className)
        return [...names].sort()
      }, [project.powers, powers])
      const variableOptions = useMemo(() => {
        const map = new Map()
        for (const variable of project.keywordLibrary?.variables || []) {
          if (variable.className) map.set(variable.className, { className: variable.className, key: variable.key, label: variable.label })
        }
        for (const variable of variables || []) {
          if (variable.className) map.set(variable.className, { className: variable.className, key: variable.key, label: variable.label || variable.className })
        }
        return [...map.values()].sort((left, right) => left.className.localeCompare(right.className))
      }, [project.keywordLibrary, variables])
      const tipOptions = useMemo(() => [
        ...HOVER_TIP_OPTIONS,
        ...(tips || []).filter((entry) => entry.key).map((entry) => [`custom:${entry.key}`, entry.label || entry.key]),
      ], [tips])
      const availableKeywords = useMemo(() => {        const map = new Map()
        for (const entry of keywordIndex?.values?.() || []) {
          if (!entry?.label) continue
          const key = `${entry.holder || ''}.${entry.field || entry.code || entry.label}`
          if (!map.has(key)) map.set(key, { ...entry, ref: entry.holder && entry.holder !== 'CardKeyword' ? `${entry.holder}.${entry.field}` : entry.code })
        }
        return [...map.values()].sort((left, right) => left.label.localeCompare(right.label, 'zh-CN'))
      }, [keywordIndex])
      const targetKey = (target) => ({ base: 'keywords', added: 'upgradeKeywordsAdded', removed: 'upgradeKeywordsRemoved' })[target]
      const addKeyword = (target, ref) => {
        const field = targetKey(target)
        const next = { ...draft }
        next[field] = [...new Set([...(draft[field] || []), ref])]
        if (target === 'base') {
          next.upgradeKeywordsAdded = (draft.upgradeKeywordsAdded || []).filter((entry) => entry !== ref)
          next.upgradeKeywordsRemoved = (draft.upgradeKeywordsRemoved || []).filter((entry) => entry !== ref)
        } else if (target === 'added') {
          next.keywords = (draft.keywords || []).filter((entry) => entry !== ref)
          next.upgradeKeywordsRemoved = (draft.upgradeKeywordsRemoved || []).filter((entry) => entry !== ref)
        } else {
          next.keywords = [...new Set([...(draft.keywords || []), ref])]
        }
        setDraft(next)
      }
      const removeKeyword = (target, ref) => {
        const field = targetKey(target)
        setDraft({ ...draft, [field]: (draft[field] || []).filter((entry) => entry !== ref) })
      }
      const setPower = (index, patch) => {
        const next = [...(draft.powers || [])]
        next[index] = { ...next[index], ...patch }
        set({ powers: next })
      }
      const setVariable = (index, patch) => {
        const next = [...(draft.dynamicVars || [])]
        next[index] = { ...next[index], ...patch }
        set({ dynamicVars: next })
      }
      const renderKeywordGroup = (target, label, hint) => {
        const refs = draft[targetKey(target)] || []
        return h('div', { className: 'ms2-keywordGroup' },
          h('div', { className: 'ms2-keywordGroupHead' },
            h('span', { className: `ms2-keywordGroupTitle is-${target}` }, label),
            h('span', { className: 'ms2-hint' }, hint),
          ),
          h('div', { className: 'ms2-keywordChips' },
            refs.length === 0 ? h('span', { className: 'ms2-hint' }, t('card.noKeywords')) : null,
            refs.map((ref) => {
              const meta = keywordMetaFor(ref, keywordIndex)
              return h('span', { key: ref, className: `ms2-keyword is-${target} is-${meta.position}`, title: cleanGameText(meta.description) || ref },
                h('span', null, meta.label),
                h('button', { type: 'button', className: 'ms2-keywordRemove', onClick: () => removeKeyword(target, ref), title: t('collection.delete') }, h(Icon, { name: 'close', size: 11 })),
              )
            }),
            h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => setPicker({ target }) }, h(Icon, { name: 'plus', size: 12 }), t('card.addKeyword')),
            h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => onNewKeyword?.(target) }, h(Icon, { name: 'wand', size: 12 }), t('card.newKeyword')),
          ),
        )
      }
      return h('div', { className: 'ms2-presetGrid' },
        h('div', { className: 'ms2-presetMain' },
          h('div', { className: 'ms2-card ms2-form' },
            h('div', { className: 'ms2-cardTitle' }, h(Icon, { name: 'edit', size: 16 }), t('card.presetTitle')),
            h('div', { className: 'ms2-fields' },
              h(FieldRow, { label: t('field.className') }, h(TextInput, { value: draft.className, onChange: (event) => set({ className: event.target.value }) })),
              h(FieldRow, { label: t('field.title') }, h(TextInput, { value: draft.title, onChange: (event) => set({ title: event.target.value }) })),
              h(FieldRow, { label: t('field.cost') }, h(NumberInput, { value: draft.cost, onChange: (event) => set({ cost: Number(event.target.value) }) })),
              h(FieldRow, { label: t('field.type') }, h(SelectInput, { value: draft.type, options: CARD_TYPES, labels: TYPE_LABEL, onChange: (event) => {
                const type = event.target.value
                const target = type === 'Power' ? 'Self' : (type === 'Status' || type === 'Curse' || type === 'Quest' ? 'None' : draft.target)
                set({ type, target })
              } })),
              h(FieldRow, { label: t('field.rarity') }, h(SelectInput, { value: draft.rarity, options: CARD_RARITIES, labels: RARITY_LABEL, onChange: (event) => set({ rarity: event.target.value }) })),
              h(FieldRow, { label: t('field.target') }, h(SelectInput, { value: draft.target, options: CARD_TARGETS, labels: Object.fromEntries(CARD_TARGETS.map((value) => [value, targetLabel(t, value)])), onChange: (event) => set({ target: event.target.value }) })),
              h(FieldRow, { label: t('field.pool') }, h(TextInput, { value: draft.pool || '', onChange: (event) => set({ pool: event.target.value }) })),
            ),
            h('p', { className: 'ms2-hint ms2-full' }, t('card.targetHint')),
            h('div', { className: 'ms2-actionsRow' },
              h(Check, { label: 'X 费', checked: draft.costX === true, onChange: (value) => set({ costX: value }) }),
              h('label', { className: 'ms2-inlineNumber' }, h('span', null, t('field.cost') + ' +'), h(NumberInput, { value: draft.costUpgrade ?? 0, onChange: (event) => set({ costUpgrade: Number(event.target.value) }) })),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'sword', size: 15 }), t('card.attackSection')),
              h(Check, { label: t('field.hasAttack'), checked: draft.hasAttack === true, onChange: (value) => set({ hasAttack: value }) }),
              draft.hasAttack ? h('div', { className: 'ms2-fields ms2-inlineFields' },
                h(FieldRow, { label: t('field.damage') }, h(NumberInput, { value: draft.damage ?? 0, onChange: (event) => set({ damage: Number(event.target.value) }) })),
                h(FieldRow, { label: t('field.hits') }, h(NumberInput, { min: 1, value: draft.hits ?? 1, onChange: (event) => set({ hits: Math.max(1, Number(event.target.value)) }) })),
                h(FieldRow, { label: t('field.upgradeDamage') }, h(NumberInput, { value: draft.upgradeDamage ?? 0, onChange: (event) => set({ upgradeDamage: Number(event.target.value) }) })),
              ) : null,
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'shield', size: 15 }), t('card.blockSection')),
              h(Check, { label: t('field.hasBlock'), checked: draft.hasBlock === true, onChange: (value) => set({ hasBlock: value }) }),
              draft.hasBlock ? h('div', { className: 'ms2-fields ms2-inlineFields' },
                h(FieldRow, { label: t('field.block') }, h(NumberInput, { value: draft.block ?? 0, onChange: (event) => set({ block: Number(event.target.value) }) })),
                h(FieldRow, { label: t('field.upgradeBlock') }, h(NumberInput, { value: draft.upgradeBlock ?? 0, onChange: (event) => set({ upgradeBlock: Number(event.target.value) }) })),
              ) : null,
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'cards', size: 15 }), t('card.resourceSection')),
              h('div', { className: 'ms2-fields ms2-inlineFields' },
                h(FieldRow, { label: t('field.draw') }, h(NumberInput, { value: draft.draw ?? 0, onChange: (event) => set({ draw: Number(event.target.value) }) })),
                h(FieldRow, { label: t('field.upgradeDraw') }, h(NumberInput, { value: draft.upgradeDraw ?? 0, onChange: (event) => set({ upgradeDraw: Number(event.target.value) }) })),
                h(FieldRow, { label: t('field.energy') }, h(NumberInput, { value: draft.energy ?? 0, onChange: (event) => set({ energy: Number(event.target.value) }) })),
                h(FieldRow, { label: t('field.upgradeEnergy') }, h(NumberInput, { value: draft.upgradeEnergy ?? 0, onChange: (event) => set({ upgradeEnergy: Number(event.target.value) }) })),
              ),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'power', size: 15 }), t('card.powers')),
              (draft.powers || []).length === 0 ? h('p', { className: 'ms2-hint' }, t('card.noPowers')) : null,
              (draft.powers || []).map((power, index) => {
                const meta = powerMeta(power.name)
                const projectPower = (project.powers || []).find((entry) => entry.className === power.name || entry.className === `${power.name}Power`)
                const explanation = projectPower?.descriptionPlain || projectPower?.description || meta.description || ''
                const base = Number(power.amount) || 0
                const upgraded = base + (Number(power.upgrade) || 0)
                const targetValue = power.target === 'self' ? 'Self' : (!power.target || power.target === 'enemy') ? 'card' : power.target
                const targetOptions = powerTargetsForCard(draft.target)
                if (!targetOptions.includes(targetValue)) targetOptions.push(targetValue)
                return h('div', { key: index, className: 'ms2-powerEffect' },
                  h('div', { className: 'ms2-effectRow' },
                    h('label', { className: 'ms2-effectField' },
                      h('span', null, t('card.powerName')),
                      h(SelectInput, { value: power.name || '', options: powerOptions, labels: Object.fromEntries(powerOptions.map((name) => [name, `${powerMeta(name).label} (${name})`])), onChange: (event) => setPower(index, { name: event.target.value }) }),
                    ),
                    h('label', { className: 'ms2-effectField' },
                      h('span', null, t('card.powerAmount')),
                      h(NumberInput, { min: 0, title: t('card.powerAmount'), value: power.amount ?? 0, onChange: (event) => setPower(index, { amount: Number(event.target.value) }) }),
                    ),
                    h('label', { className: 'ms2-effectField' },
                      h('span', null, t('card.powerUpgrade')),
                      h(NumberInput, { min: 0, title: t('card.powerUpgradeHint'), value: power.upgrade ?? 0, onChange: (event) => setPower(index, { upgrade: Number(event.target.value) }) }),
                    ),
                    h('label', { className: 'ms2-effectField' },
                      h('span', null, t('card.powerTarget')),
                      h(SelectInput, {
                        value: targetValue, options: targetOptions,
                        labels: { card: t('card.powerFollowCard'), ...Object.fromEntries(targetOptions.filter((value) => value !== 'card').map((value) => [value, targetLabel(t, value)])) },
                        onChange: (event) => setPower(index, { target: event.target.value }),
                      }),
                    ),
                    h('button', { type: 'button', className: 'ms2-iconBtn danger', title: t('collection.delete'), onClick: () => set({ powers: draft.powers.filter((_, powerIndex) => powerIndex !== index) }) }, h(Icon, { name: 'trash', size: 14 })),
                  ),
                  h('p', { className: 'ms2-hint' }, fill(t('card.powerSummary'), { base, upgraded }), explanation ? ` · ${explanation}` : ''),
                  h('p', { className: 'ms2-hint' }, `${t('card.powerUpgradeHint')} ${t('card.powerTargetHint')}`),
                )
              }),
              h('div', { className: 'ms2-actionsRow' },
                h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => {
                  const existing = (draft.powers || []).findIndex((power) => (power.name || 'Vulnerable') === 'Vulnerable')
                  if (existing >= 0) {
                    const current = draft.powers[existing]
                    setPower(existing, { amount: (Number(current.amount) || 0) + 1 })
                  } else {
                    set({ powers: [...(draft.powers || []), { name: 'Vulnerable', amount: 1, upgrade: 1, target: 'card' }] })
                  }
                } }, h(Icon, { name: 'plus', size: 13 }), t('card.addPower')),
                h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => onNewPower?.() }, h(Icon, { name: 'wand', size: 13 }), t('card.addPowerInline')),
              ),
              h('p', { className: 'ms2-hint' }, t('card.addPowerInlineHint')),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'wand', size: 15 }), t('semantic.title')),
              h('p', { className: 'ms2-hint' }, t('semantic.hint')),
              h('textarea', {
                className: 'ms2-input ms2-textarea ms2-descText', rows: 4, value: semanticText,
                placeholder: t('semantic.placeholder'),
                onChange: (event) => setSemanticText(event.target.value),
                onBlur: () => set({ semanticEffects: parseSemanticEffectText(semanticText) }),
              }),
              h('p', { className: 'ms2-hint' }, t('semantic.format')),
              (draft.semanticEffects || []).length
                ? h('div', { className: 'ms2-keywordChips' }, draft.semanticEffects.map((effect, index) => h('span', { key: index, className: 'ms2-chip is-active' }, `${SEMANTIC_ACTION_LABELS[effect.action] || effect.action} ${effect.amount}${effect.power ? ` · ${effect.power}` : ''}`)))
                : h('p', { className: 'ms2-hint' }, t('semantic.none')),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'scroll', size: 15 }), t('card.keywords')),
              h('p', { className: 'ms2-hint' }, t('card.keywordHint')),
              renderKeywordGroup('base', t('card.keywords'), t('card.positionBefore')),
              renderKeywordGroup('added', t('card.upgradeAdded'), ''),
              renderKeywordGroup('removed', t('card.upgradeRemoved'), ''),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'code', size: 15 }), t('card.dynamicVars')),
              (draft.dynamicVars || []).length === 0 ? h('p', { className: 'ms2-hint' }, t('card.noVariables')) : null,
              (draft.dynamicVars || []).map((entry, index) => h('div', { key: index, className: 'ms2-varRow' },
                h('input', { className: 'ms2-input', list: 'ms2-variable-options', value: entry.className || '', placeholder: t('card.varClass'), onChange: (event) => {
                  const found = variableOptions.find((option) => option.className === event.target.value)
                  setVariable(index, { className: event.target.value, ...(found ? { key: found.key } : {}) })
                } }),
                h('input', { className: 'ms2-input', value: entry.key || '', placeholder: t('card.varKey'), onChange: (event) => setVariable(index, { key: event.target.value }) }),
                h(NumberInput, { value: entry.value ?? 0, placeholder: t('card.varValue'), onChange: (event) => setVariable(index, { value: Number(event.target.value) }) }),
                h(NumberInput, { value: entry.upgrade ?? 0, placeholder: t('card.varUpgrade'), onChange: (event) => setVariable(index, { upgrade: Number(event.target.value) }) }),
                h('button', { type: 'button', className: 'ms2-iconBtn danger', title: t('collection.delete'), onClick: () => set({ dynamicVars: draft.dynamicVars.filter((_, varIndex) => varIndex !== index) }) }, h(Icon, { name: 'trash', size: 14 })),
              )),
              h('datalist', { id: 'ms2-variable-options' }, variableOptions.map((option) => h('option', { key: option.className, value: option.className }, option.label))),
              h('div', { className: 'ms2-actionsRow' },
                h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => set({ dynamicVars: [...(draft.dynamicVars || []), { className: '', key: '', value: 0, upgrade: 0 }] }) }, h(Icon, { name: 'plus', size: 13 }), t('card.addDynamicVar')),
                h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => onNewVariable?.() }, h(Icon, { name: 'wand', size: 13 }), t('card.newVariable')),
              ),
              h('p', { className: 'ms2-hint' }, t('card.varHint')),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'eye', size: 15 }), t('card.hoverTips')),
              h('p', { className: 'ms2-hint' }, t('card.hoverTipsHint')),
              h('div', { className: 'ms2-keywordChips' },
                tipOptions.map(([value, label]) => {
                  const selected = (draft.hoverTips || []).includes(value)
                  return h('button', {
                    key: value, type: 'button', className: `ms2-chip${selected ? ' is-active' : ''}`,
                    onClick: () => set({ hoverTips: selected ? (draft.hoverTips || []).filter((entry) => entry !== value) : [...(draft.hoverTips || []), value] }),
                  }, selected ? '✓ ' : '', label)
                }),
                h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => onNewTip?.() }, h(Icon, { name: 'plus', size: 12 }), t('card.newTip')),
              ),
              h('p', { className: 'ms2-hint' }, t('card.tipHint')),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'image', size: 15 }), t('card.artSection')),
              h(ImageInput, { label: t('field.portrait'), value: draft.portrait || '', images, listId: 'ms2-card-portrait-images', onChange: (value) => set({ portrait: value }) }),
              h(ImagePreview, { path: draft.portrait, emptyText: t('card.defaultArt') }),
              h(ImageInput, { label: t('field.frame'), value: draft.frame || '', images, listId: 'ms2-card-frame-images', onChange: (value) => set({ frame: value }) }),
              h(ImagePreview, { path: draft.frame, emptyText: t('card.framePreview') }),
              h(ImageInput, { label: t('card.globalFrame'), value: settings?.cardFrame || '', images, listId: 'ms2-card-global-frame-images', onChange: (value) => onSettings?.({ cardFrame: value }) }),
              h('p', { className: 'ms2-hint' }, `res://${project.modId || 'Mod'}/images/card_portraits/${draft.className || 'Class'}.png`),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'scroll', size: 15 }), t('field.description'), ' ', h('span', { className: draft.descriptionManual ? 'ms2-tag warn' : 'ms2-tag' }, draft.descriptionManual ? t('card.manual') : t('card.auto'))),
              h('textarea', {
                className: 'ms2-input ms2-textarea ms2-descText', rows: 5, value: description || '',
                onChange: (event) => set({ description: event.target.value, descriptionManual: true }),
              }),
              h('div', { className: 'ms2-actionsRow' },
                h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => set({ description: generated, descriptionManual: false }) }, h(Icon, { name: 'wand', size: 13 }), t('card.generateDescription')),
                h('span', { className: 'ms2-hint' }, t('card.descriptionHint')),
              ),
              h(FieldRow, { label: t('field.customText') }, h(TextInput, { value: draft.customText || '', onChange: (event) => set({ customText: event.target.value }) })),
            ),
            h('div', { className: 'ms2-actionsRow' },
              h(Check, { label: t('field.starter'), checked: draft.starter === true, onChange: (value) => set({ starter: value }) }),
              draft.starter ? h('label', { className: 'ms2-effectField ms2-inlineField' },
                h('span', null, t('field.starterCount')),
                h(NumberInput, { min: 1, value: draft.starterCount ?? 1, onChange: (event) => set({ starterCount: Math.max(1, Number(event.target.value) || 1) }) }),
              ) : null,
              h(Check, { label: t('field.enabled'), checked: draft.enabled !== false, onChange: (value) => set({ enabled: value }) }),
            ),
            !isValidClass(draft.className) ? h('p', { className: 'ms2-errorText' }, t('card.invalidClass')) : null,
            h('div', { className: 'ms2-formActions' },
              onCancel ? h('button', { type: 'button', className: 'ms2-btn', onClick: onCancel }, t('common.cancel')) : null,
              h('button', { type: 'button', className: 'ms2-btn accent', disabled: !isValidClass(draft.className), onClick: onSave }, h(Icon, { name: 'save', size: 14 }), editing ? t('common.save') : t('card.saveToLibrary')),
            ),
          ),
        ),
        h('aside', { className: 'ms2-presetSide' },
          h(CardPreview, { t, card: { ...draft, description }, upgraded: previewUpgraded, keywordIndex }),
          h(Check, { label: t('card.previewUpgraded'), checked: previewUpgraded, onChange: setPreviewUpgraded }),
          h('div', { className: 'ms2-hint ms2-presetNote' }, t('card.presetDesc')),
        ),
        picker ? h(Modal, { title: t('card.addKeyword'), onClose: () => setPicker(null), wide: true },
          h('div', { className: 'ms2-keywordPicker' },
            availableKeywords.map((entry) => {
              const ref = entry.ref
              const selected = (draft[targetKey(picker.target)] || []).includes(ref)
              return h('button', {
                key: `${entry.holder || ''}.${entry.field || entry.label}`,
                type: 'button',
                className: `ms2-keywordPick${selected ? ' is-selected' : ''}`,
                onClick: () => addKeyword(picker.target, ref),
              },
                h('span', { className: `ms2-keywordPickDot is-${entry.position || 'before'}` }),
                h('span', { className: 'ms2-keywordPickLabel' }, entry.label),
                h('small', null, entry.holder && entry.holder !== 'CardKeyword' ? `${entry.holder}.${entry.field}` : entry.code || ''),
              )
            }),
          ),
          h('div', { className: 'ms2-modalActions' },
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: () => setPicker(null) }, t('common.done')),
          ),
        ) : null,
      )
    }

    function KeywordLibraryPage({ t, project, keywords, variables, tips, onKeywordsChange, onVariablesChange, onTipsChange, onNewKeyword, onNewVariable, onNewTip }) {
      const [tab, setTab] = useState('keywords')
      const [query, setQuery] = useState('')
      const [selected, setSelected] = useState(null)
      const [editor, setEditor] = useState(null)
      const keywordItems = useMemo(() => [
        ...(project.keywordLibrary?.keywords || []).map((entry) => ({ ...entry, isCustom: false })),
        ...(keywords || []).map((entry) => ({
          ...entry,
          code: entry.fieldName, field: entry.fieldName, holder: entry.className,
          position: entry.position === 'after' ? 'after' : 'before', source: 'custom',
          locKey: entry.locKey || '', label: entry.label || entry.fieldName, description: entry.description || '', isCustom: true,
        })),
      ], [project.keywordLibrary, keywords])
      const variableItems = useMemo(() => [
        ...(project.keywordLibrary?.variables || []).map((entry) => ({ ...entry, isCustom: false })),
        ...(variables || []).map((entry) => ({
          ...entry,
          locKey: String(entry.key || '').toUpperCase(), source: 'custom', kind: 'variable',
          label: entry.label || entry.className, description: entry.description || '', isCustom: true, className: entry.className,
        })),
      ], [project.keywordLibrary, variables])
      const tipItems = useMemo(() => [
        ...(project.keywordLibrary?.tips || []).map((entry) => ({ ...entry, isCustom: false })),
        ...(tips || []).map((entry) => ({
          ...entry,
          locKey: entry.key || entry.locKey || '', source: 'custom', kind: 'tip',
          label: entry.label || entry.title || entry.key, description: entry.description || '', isCustom: true,
        })),
      ], [project.keywordLibrary, tips])
      const sourceLabel = (source) => source === 'custom' ? t('card.originCustom') : source === 'mod' ? t('card.originMod') : t('card.originGame')
      const rows = tab === 'keywords' ? keywordItems : tab === 'variables' ? variableItems : tipItems
      const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase()
        return rows.filter((entry) => !needle || `${entry.label} ${entry.code || entry.key || ''} ${entry.description || ''} ${entry.locKey || ''}`.toLowerCase().includes(needle))
      }, [rows, query])
      const keyOf = (entry) => entry.uid || `${entry.source}.${entry.locKey || entry.code || entry.label}`
      const current = filtered.find((entry) => keyOf(entry) === selected) || rows.find((entry) => keyOf(entry) === selected) || null
      useEffect(() => {
        if (selected && !rows.some((entry) => keyOf(entry) === selected)) setSelected(null)
      }, [rows, selected])
      useEffect(() => {
        if (!selected && filtered.length > 0) setSelected(keyOf(filtered[0]))
      }, [filtered, selected])
      const saveEditor = () => {
        if (!editor) return
        if (editor.type === 'keyword') {
          const value = editor.value
          const exists = (keywords || []).some((entry) => entry.uid === value.uid)
          const next = exists ? (keywords || []).map((entry) => entry.uid === value.uid ? value : entry) : [...(keywords || []), value]
          onKeywordsChange(next)
          setSelected(value.uid)
        } else if (editor.type === 'variable') {
          const value = editor.value
          const exists = (variables || []).some((entry) => entry.uid === value.uid)
          const next = exists ? (variables || []).map((entry) => entry.uid === value.uid ? value : entry) : [...(variables || []), value]
          onVariablesChange(next)
          setSelected(value.uid)
        } else {
          const value = editor.value
          const exists = (tips || []).some((entry) => entry.uid === value.uid)
          const next = exists ? (tips || []).map((entry) => entry.uid === value.uid ? value : entry) : [...(tips || []), value]
          onTipsChange(next)
          setSelected(value.uid)
        }
        setEditor(null)
      }
      const removeCurrent = () => {
        if (!current?.isCustom) return
        if (tab === 'keywords') onKeywordsChange((keywords || []).filter((entry) => entry.uid !== current.uid))
        else if (tab === 'variables') onVariablesChange((variables || []).filter((entry) => entry.uid !== current.uid))
        else onTipsChange((tips || []).filter((entry) => entry.uid !== current.uid))
        setSelected(null)
      }
      const startKeyword = () => setEditor({ type: 'keyword', value: onNewKeyword ? onNewKeyword() : newKeywordDraft(project.modId) })
      const startVariable = () => setEditor({ type: 'variable', value: onNewVariable ? onNewVariable() : newVariableDraft() })
      const startTip = () => setEditor({ type: 'tip', value: onNewTip ? onNewTip() : newTipDraft(project.modId) })
      return h('div', { className: 'ms2-keywordPage' },
        h('div', { className: 'ms2-toolbar' },
          h('div', { className: 'ms2-subtabs' },
            h('button', { type: 'button', className: tab === 'keywords' ? 'is-active' : '', onClick: () => { setTab('keywords'); setSelected(null) } }, h(Icon, { name: 'scroll', size: 14 }), `${t('card.keywords')} ${keywordItems.length}`),
            h('button', { type: 'button', className: tab === 'variables' ? 'is-active' : '', onClick: () => { setTab('variables'); setSelected(null) } }, h(Icon, { name: 'code', size: 14 }), `${t('card.dynamicVars')} ${variableItems.length}`),
            h('button', { type: 'button', className: tab === 'tips' ? 'is-active' : '', onClick: () => { setTab('tips'); setSelected(null) } }, h(Icon, { name: 'book', size: 14 }), `${t('card.tipTab')} ${tipItems.length}`),
          ),
          h('div', { className: 'ms2-search' }, h(Icon, { name: 'search', size: 15 }), h('input', { className: 'ms2-input', placeholder: tab === 'keywords' ? t('card.searchKeywords') : t('card.searchVariables'), value: query, onChange: (event) => setQuery(event.target.value) })),
          h('span', { className: 'ms2-pill muted' }, fill(t('page.filtered'), { count: filtered.length })),
          tab === 'keywords' ? h('button', { type: 'button', className: 'ms2-btn accent', onClick: startKeyword }, h(Icon, { name: 'plus', size: 14 }), t('card.newKeyword')) : null,
          tab === 'variables' ? h('button', { type: 'button', className: 'ms2-btn accent', onClick: startVariable }, h(Icon, { name: 'plus', size: 14 }), t('card.newVariable')) : null,
          tab === 'tips' ? h('button', { type: 'button', className: 'ms2-btn accent', onClick: startTip }, h(Icon, { name: 'plus', size: 14 }), t('card.newTip')) : null,
        ),
        h('p', { className: 'ms2-hint' }, t('card.keywordLibHint'), ' ', t('card.keywordSourceHint')),
        h('div', { className: 'ms2-library ms2-keywordLibrary' },
          h('div', { className: 'ms2-keywordList' },
            filtered.length === 0 ? h(Empty, { t }) : filtered.map((entry) => {
              const key = keyOf(entry)
              const active = key === selected
              return h('button', {
                key, type: 'button', className: `ms2-keywordRow${active ? ' is-selected' : ''}`, onClick: () => setSelected(key),
              },
                h('span', { className: `ms2-keywordRowBar is-${entry.position || 'before'}` }),
                h('span', { className: 'ms2-keywordRowMain' },
                  h('strong', null, entry.label),
                  h('span', { className: 'ms2-keywordRowSub' }, tab === 'keywords'
                    ? `${sourceLabel(entry.source)} · ${entry.position === 'after' ? t('card.positionAfter') : t('card.positionBefore')}`
                    : `${sourceLabel(entry.source)} · ${entry.key || entry.locKey || ''}`),
                ),
                entry.isCustom ? h('span', { className: 'ms2-tag' }, t('card.originCustom')) : null,
              )
            }),
          ),
          h('div', { className: 'ms2-detailPane ms2-keywordDetail' },
            current ? h('div', { className: 'ms2-detail' },
              h('div', { className: 'ms2-detailHead' },
                h('h3', null, current.label),
                h('div', { className: 'ms2-pills' },
                  h('span', { className: 'ms2-pill' }, sourceLabel(current.source)),
                  tab === 'keywords' ? h('span', { className: 'ms2-pill muted' }, current.position === 'after' ? t('card.positionAfter') : t('card.positionBefore')) : null,
                  current.isCustom ? h('span', { className: 'ms2-pill' }, t('card.originCustom')) : null,
                ),
              ),
              current.description ? h('p', { className: 'ms2-desc' }, h(RichText, { text: current.description })) : h('p', { className: 'ms2-hint' }, t('common.none')),
              h('div', { className: 'ms2-kvs' },
                tab === 'keywords'
                  ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.keywordCode')), h('code', { title: current.holder && current.holder !== 'CardKeyword' ? `${current.holder}.${current.field}` : `CardKeyword.${current.code}` }, current.holder && current.holder !== 'CardKeyword' ? `${current.holder}.${current.field}` : `CardKeyword.${current.code}`))
                  : tab === 'variables'
                    ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.varClass')), h('code', { title: current.className || '' }, current.className || '—'))
                    : null,
                h('div', { className: 'ms2-kv' }, h('span', null, t('card.keywordLocKey')), h('code', { title: current.locKey || '' }, current.locKey || '—')),
                current.file ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.sourceCode')), h('code', { title: `${current.file}:${current.line}` }, `${current.file}:${current.line}`)) : null,
              ),
              current.isCustom ? h('div', { className: 'ms2-detailActions' },
                h('button', { type: 'button', className: 'ms2-btn accent', onClick: () => setEditor({ type: tab === 'keywords' ? 'keyword' : tab === 'variables' ? 'variable' : 'tip', value: { ...current } }) }, h(Icon, { name: 'edit', size: 14 }), t('common.save')),
                h('button', { type: 'button', className: 'ms2-btn danger', onClick: removeCurrent }, h(Icon, { name: 'trash', size: 14 }), t('collection.delete')),
              ) : null,
            ) : h(Empty, { t }, t('common.select')),
          ),
        ),
        editor ? h(Modal, { title: editor.type === 'keyword' ? t('card.newKeyword') : editor.type === 'variable' ? t('card.newVariable') : t('card.newTip'), onClose: () => setEditor(null), wide: true },
          editor.type === 'keyword'
            ? h('div', { className: 'ms2-fields' },
              h(FieldRow, { label: t('card.keywordHolder') }, h(TextInput, { value: editor.value.className || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, className: event.target.value } }) })),
              h(FieldRow, { label: t('card.keywordField') }, h(TextInput, { value: editor.value.fieldName || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, fieldName: event.target.value } }) })),
              h(FieldRow, { label: t('card.keywordKey') }, h(TextInput, { value: editor.value.key || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, key: event.target.value } }) })),
              h(FieldRow, { label: t('card.keywordLabel') }, h(TextInput, { value: editor.value.label || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, label: event.target.value } }) })),
              h(FieldRow, { label: t('card.keywordPosition') }, h(SelectInput, { value: editor.value.position || 'before', options: ['before', 'after'], labels: { before: t('card.positionBefore'), after: t('card.positionAfter') }, onChange: (event) => setEditor({ ...editor, value: { ...editor.value, position: event.target.value } }) })),
              h(FieldRow, { label: t('card.keywordLocKey') }, h(TextInput, { value: editor.value.locKey || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, locKey: event.target.value } }) })),
              h(FieldRow, { label: t('card.keywordDescription'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 4, value: editor.value.description || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, description: event.target.value } }) })),
              h('p', { className: 'ms2-hint ms2-full' }, `${t('card.keywordCode')}: ${editor.value.className || 'ModKeywords'}.${editor.value.fieldName || 'Keyword'}`, ' · ', t('card.codeHint')),
            )
            : editor.type === 'variable'
              ? h('div', { className: 'ms2-fields' },
                h(FieldRow, { label: t('card.varClass') }, h(TextInput, { value: editor.value.className || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, className: event.target.value } }) })),
                h(FieldRow, { label: t('card.varKey') }, h(TextInput, { value: editor.value.key || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, key: event.target.value } }) })),
                h(FieldRow, { label: t('card.keywordLabel') }, h(TextInput, { value: editor.value.label || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, label: event.target.value } }) })),
                h(FieldRow, { label: t('card.varValue') }, h(NumberInput, { value: editor.value.value ?? 0, onChange: (event) => setEditor({ ...editor, value: { ...editor.value, value: Number(event.target.value) } }) })),
                h(FieldRow, { label: t('card.varDescription'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 4, value: editor.value.description || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, description: event.target.value } }) })),
                h('p', { className: 'ms2-hint ms2-full' }, `${t('card.keywordLocKey')}: ${String(editor.value.key || '').toUpperCase()}`, ' · ', t('card.codeHint')),
              )
              : h('div', { className: 'ms2-fields' },
                h(FieldRow, { label: t('card.tipKey') }, h(TextInput, { value: editor.value.key || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, key: event.target.value } }) })),
                h(FieldRow, { label: t('card.tipLabel') }, h(TextInput, { value: editor.value.label || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, label: event.target.value } }) })),
                h(FieldRow, { label: t('card.tipDescription'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 4, value: editor.value.description || '', onChange: (event) => setEditor({ ...editor, value: { ...editor.value, description: event.target.value } }) })),
                h('p', { className: 'ms2-hint ms2-full' }, t('card.tipHint')),
              ),
          h('div', { className: 'ms2-modalActions' },
            h('button', { type: 'button', className: 'ms2-btn', onClick: () => setEditor(null) }, t('common.cancel')),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: saveEditor }, h(Icon, { name: 'save', size: 14 }), t('common.save')),
          ),
        ) : null,
      )
    }


    function CardDetail(props) {
      if (!props.card) return h(Empty, { t: props.t }, props.t('common.select'))
      return h(CardDetailBody, props)
    }

    function CardDetailBody({ t, card, state, onEdit, onImport, onDelete, onDuplicate, onGenerate, showUpgraded, onToggleUpgrade, keywordIndex, variables }) {
      const status = statusFor(state, 'cards', card.className, Boolean(card.uid && !String(card.uid).startsWith('impl:')))
      const baseRich = richCardText(card, false)
      const upgradedRich = richCardText(card, true)
      const diff = useMemo(() => diffRichText(baseRich, upgradedRich), [baseRich, upgradedRich])
      const damage = Number(card.damage) + (showUpgraded ? Number(card.upgradeDamage) || 0 : 0)
      const block = Number(card.block) + (showUpgraded ? Number(card.upgradeBlock) || 0 : 0)
      const draw = Number(card.draw ?? card.cards) + (showUpgraded ? Number(card.upgradeDraw) || 0 : 0)
      const energy = Number(card.energy) + (showUpgraded ? Number(card.upgradeEnergy) || 0 : 0)
      const cost = cardDisplayCost(card, showUpgraded)
      const groups = cardKeywordGroups(card, showUpgraded, keywordIndex)
      const description = stripKeywordLines(showUpgraded ? diff.upgraded : diff.base, groups)
      const baseGroups = cardKeywordGroups(card, false, keywordIndex)
      const upgradedGroups = cardKeywordGroups(card, true, keywordIndex)
      const variableLabels = useMemo(() => {
        const map = new Map((state?.project?.keywordLibrary?.variables || []).map((entry) => [entry.key, entry.label]))
        for (const variable of variables || []) {
          if (variable.key) map.set(variable.key, variable.label || variable.className)
          if (variable.className) map.set(variable.className, variable.label || variable.className)
        }
        return map
      }, [state, variables])
      const variableRows = [
        ...(card.dynamicVars || []).map((entry) => ({
          label: variableLabels.get(entry.name || entry.key) || humanizeVariable(entry.name || entry.key || entry.className),
          value: Number(entry.value) + (showUpgraded ? Number(card.varUpgrades?.[entry.name] ?? entry.upgrade) || 0 : 0),
        })),
        ...(card.powers || []).map((power) => ({
          label: powerMeta(power.name).label,
          value: Number(power.amount) + (showUpgraded ? Number(power.upgrade) || 0 : 0),
        })),
      ].filter((entry) => entry.value !== 0)
      return h('div', { className: 'ms2-detail ms2-cardDetail' },
        h('div', { className: 'ms2-cardDetailCard' }, h(GameCard, {
          t, card, size: 'large', upgraded: showUpgraded, showStatus: false, keywordIndex,
        })),
        h('div', { className: 'ms2-detailHead' },
          h('h3', { title: card.title || card.className }, card.title || card.className),
          h('div', { className: 'ms2-pills' },
            h('span', { className: 'ms2-pill cost' }, `${cost} 费`),
            h('span', { className: `ms2-pill type-${card.type}` }, typeLabel(card.type)),
            h('span', { className: 'ms2-pill rarity' }, rarityLabel(card.rarity)),
            card.pool ? h('span', { className: 'ms2-pill muted' }, card.pool) : null,
            h(StatusDot, { t, status }),
          ),
        ),
        h('div', { className: 'ms2-detailToggle' },
          h('span', { className: 'ms2-toolbarLabel' }, t('card.detailUpgrade')),
          h('div', { className: 'ms2-segmented' },
            h('button', { type: 'button', className: showUpgraded ? '' : 'is-active', onClick: () => onToggleUpgrade(false) }, t('card.upgradeBefore')),
            h('button', { type: 'button', className: showUpgraded ? 'is-active' : '', onClick: () => onToggleUpgrade(true) }, t('card.upgradeAfter')),
          ),
          h('span', { className: 'ms2-diffLegend' },
            h('span', { className: 'ms2-rt-diffdown' }, t('card.upgradeBefore')),
            h('span', { className: 'ms2-diffArrow' }, '→'),
            h('span', { className: 'ms2-rt-diffup' }, t('card.upgradeAfter')),
          ),
        ),
        h('p', { className: 'ms2-desc' }, description ? h(RichText, { text: description }) : t('card.descriptionHint')),
        h('div', { className: 'ms2-keywordSections' },
          [
            ['before', t('card.prefixKeywords'), groups.prefix],
            ['after', t('card.suffixKeywords'), groups.suffix],
          ].map(([position, label, items]) => h('div', { key: position, className: `ms2-keywordSection is-${position}` },
            h('span', { className: 'ms2-keywordSectionLabel' }, label),
            h('div', { className: 'ms2-pills' },
              items.length === 0 ? h('span', { className: 'ms2-hint' }, '—') : items.map((item) => h('span', {
                key: item.ref, className: `ms2-keyword is-${position}${item.change ? ` is-${item.change}` : ''}`, title: cleanGameText(item.description) || item.ref,
              }, item.label)),
            ),
          )),
          baseGroups.items.length !== upgradedGroups.items.length || baseGroups.items.some((item, index) => upgradedGroups.items[index]?.label !== item.label)
            ? h('span', { className: 'ms2-hint' }, `${baseGroups.items.map((item) => item.label).join(' / ') || '—'} → ${upgradedGroups.items.map((item) => item.label).join(' / ') || '—'}`)
            : null,
        ),
        h('div', { className: 'ms2-detailStats' },
          card.hasAttack ? h('span', { className: 'ms2-statPill tone-damage' }, h(Icon, { name: 'sword', size: 13 }), `${damage}${Number(card.hits) > 1 ? ` × ${card.hits}` : ''}`) : null,
          card.hasBlock ? h('span', { className: 'ms2-statPill tone-block' }, h(Icon, { name: 'shield', size: 13 }), String(block)) : null,
          draw > 0 ? h('span', { className: 'ms2-statPill tone-draw' }, h(Icon, { name: 'cards', size: 13 }), String(draw)) : null,
          energy > 0 ? h('span', { className: 'ms2-statPill tone-energy' }, h(Icon, { name: 'power', size: 13 }), String(energy)) : null,
          Number(card.upgradeDamage) > 0 || Number(card.upgradeBlock) > 0 || Number(card.upgradeDraw) > 0 || Number(card.upgradeEnergy) > 0
            ? h('span', { className: 'ms2-statPill tone-upgrade' }, `+${[card.upgradeDamage, card.upgradeBlock, card.upgradeDraw, card.upgradeEnergy].filter((value) => Number(value) > 0).join(' / ')}`)
            : null,
        ),
        variableRows.length > 0 ? h('div', { className: 'ms2-varList' }, variableRows.map((entry, index) => h('span', { key: index, className: 'ms2-varPill', title: entry.label }, `${entry.label} `, h('strong', null, String(entry.value))))) : null,
        h('div', { className: 'ms2-kvs' },
          h('div', { className: 'ms2-kv' }, h('span', null, 'class'), h('code', { title: card.className }, card.className)),
          h('div', { className: 'ms2-kv' }, h('span', null, t('card.poolClass')), h('code', { title: card.pool || '' }, card.pool || t('card.poolUnassigned'))),
          card.image ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.art')), h('code', { title: card.image }, card.image)) : null,
          card.frame ? h('div', { className: 'ms2-kv' }, h('span', null, t('field.frame')), h('code', { title: card.frame }, card.frame)) : null,
          card.localizationKey ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.localization')), h('code', { title: card.localizationKey }, card.localizationKey)) : null,
          card.file ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.sourceCode')), h('code', { title: `${card.file}:${card.line}` }, `${card.file}:${card.line}`)) : null,
          card.base ? h('div', { className: 'ms2-kv' }, h('span', null, 'base'), h('code', { title: card.base }, card.base)) : null,
        ),
        h('div', { className: 'ms2-detailActions' },
          card.uid && !String(card.uid).startsWith('impl:') ? h('button', { type: 'button', className: 'ms2-btn accent', onClick: onEdit }, h(Icon, { name: 'edit', size: 14 }), t('card.editPreset')) : null,
          card.uid && !String(card.uid).startsWith('impl:') ? h(GenerateButton, { t, kind: 'cards', preset: card, onGenerate }) : null,
          card.uid && !String(card.uid).startsWith('impl:') ? h('button', { type: 'button', className: 'ms2-btn', onClick: onDuplicate }, h(Icon, { name: 'copy', size: 14 }), t('collection.duplicate')) : null,
          card.uid && !String(card.uid).startsWith('impl:') ? h('button', { type: 'button', className: 'ms2-btn danger', onClick: onDelete }, h(Icon, { name: 'trash', size: 14 }), t('collection.delete')) : null,
          card.uid && String(card.uid).startsWith('impl:') ? h('button', { type: 'button', className: 'ms2-btn accent', onClick: onImport }, h(Icon, { name: 'plus', size: 14 }), t('card.createDraft')) : null,
        ),
      )
    }

    // Shared pool management + batch editor for the card, relic and potion
    // libraries. The presets are the source of truth: everything here edits drafts,
    // and the next sync retires the files and localization keys it owns.
    function PoolsAndBatchPage({ t, kind, items, pools, onChangeItems, onCreatePool, onDeletePool, busy, defaultPoolLabel }) {
      const [selected, setSelected] = useState(() => new Set())
      const [moveTo, setMoveTo] = useState('')
      const [newPool, setNewPool] = useState('')
      const [confirmDelete, setConfirmDelete] = useState(false)
      const [message, setMessage] = useState(null)
      const list = Array.isArray(items) ? items : []
      const poolList = Array.isArray(pools) ? pools : []
      const selectedItems = list.filter((item) => selected.has(item.uid))
      const toggle = (uid) => setSelected((previous) => {
        const next = new Set(previous)
        if (next.has(uid)) next.delete(uid); else next.add(uid)
        return next
      })
      const poolNameOf = (item) => item.pool || defaultPoolLabel
      const applyPool = (pool) => {
        if (selectedItems.length === 0) return
        const ids = new Set(selectedItems.map((item) => item.uid))
        onChangeItems(list.map((item) => ids.has(item.uid) ? { ...item, pool } : item))
        setMessage(fill(t('batch.applied'), { count: ids.size, pool: pool || defaultPoolLabel }))
        setSelected(new Set())
      }
      const deleteSelected = () => {
        const ids = new Set(selectedItems.map((item) => item.uid))
        onChangeItems(list.filter((item) => !ids.has(item.uid)))
        setMessage(fill(t('batch.deleted'), { count: ids.size }))
        setSelected(new Set())
        setConfirmDelete(false)
      }
      const createPool = async () => {
        const name = newPool.trim()
        if (!name) return
        await onCreatePool(kind, name)
        setNewPool('')
      }
      return h('div', { className: 'ms2-page ms2-scroll' },
        h('div', { className: 'ms2-card' },
          h('div', { className: 'ms2-cardTitle' }, h(Icon, { name: 'package', size: 16 }), t('pool.subtab'), h('span', { className: 'ms2-pill muted' }, String(poolList.length))),
          h('p', { className: 'ms2-hint' }, t('pool.hint')),
          h('div', { className: 'ms2-actionsRow' },
            h(TextInput, { value: newPool, placeholder: t('pool.createHint'), onChange: (event) => setNewPool(event.target.value) }),
            h('button', { type: 'button', className: 'ms2-btn accent', disabled: busy || !newPool.trim(), onClick: createPool }, h(Icon, { name: 'plus', size: 14 }), t('pool.create')),
          ),
          poolList.length === 0
            ? h('p', { className: 'ms2-hint' }, t('pool.empty'))
            : h('div', { className: 'ms2-poolList' }, poolList.map((pool) => h('div', { key: pool.className, className: 'ms2-poolRow' },
              h('div', { className: 'ms2-poolMain' },
                h('code', null, pool.className),
                h('span', { className: `ms2-pill${pool.vanilla ? ' muted' : ''}` }, pool.vanilla ? t('pool.vanilla') : t('pool.mod')),
                h('span', { className: 'ms2-hint' }, fill(t('pool.used'), { count: pool.count ?? 0 })),
                h('span', { className: 'ms2-hint' }, poolKindLabel(t, kind === 'cards' ? 'card' : kind === 'relics' ? 'relic' : 'potion', pool.kind)),
              ),
              h('button', {
                type: 'button', className: 'ms2-btn tiny danger',
                disabled: busy || pool.vanilla || (pool.count ?? 0) > 0,
                title: pool.vanilla ? t('pool.vanillaForbidden') : (pool.count ?? 0) > 0 ? t('pool.inUse') : '',
                onClick: () => onDeletePool(kind, pool.className),
              }, h(Icon, { name: 'trash', size: 12 }), t('pool.delete')),
            ))),
        ),
        h('div', { className: 'ms2-card' },
          h('div', { className: 'ms2-cardTitle' }, h(Icon, { name: 'docs', size: 16 }), t('batch.title'), h('span', { className: 'ms2-pill muted' }, String(list.length))),
          list.length === 0
            ? h('p', { className: 'ms2-hint' }, t('pool.empty'))
            : h(React.Fragment, null,
              h('div', { className: 'ms2-actionsRow' },
                h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => setSelected(new Set(list.map((item) => item.uid))) }, t('batch.selectAll')),
                h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => setSelected(new Set()) }, t('batch.clear')),
                h('span', { className: 'ms2-hint' }, fill(t('batch.selected'), { count: selectedItems.length })),
              ),
              h('div', { className: 'ms2-actionsRow' },
                h(SelectInput, {
                  value: moveTo,
                  options: ['', ...poolList.filter((pool) => !pool.vanilla || true).map((pool) => pool.className)],
                  labels: Object.fromEntries([['', defaultPoolLabel], ...poolList.map((pool) => [pool.className, pool.className])]),
                  onChange: (event) => setMoveTo(event.target.value),
                }),
                h('button', { type: 'button', className: 'ms2-btn', disabled: busy || selectedItems.length === 0, onClick: () => applyPool(moveTo) }, h(Icon, { name: 'package', size: 13 }), t('batch.moveTo')),
                h('button', { type: 'button', className: 'ms2-btn', disabled: busy || selectedItems.length === 0, onClick: () => applyPool('') }, t('batch.removeFromPool')),
                h('button', { type: 'button', className: 'ms2-btn danger', disabled: busy || selectedItems.length === 0, onClick: () => setConfirmDelete(true) }, h(Icon, { name: 'trash', size: 13 }), t('batch.delete')),
              ),
              message ? h('p', { className: 'ms2-hint' }, message) : null,
              h('div', { className: 'ms2-savedList' }, list.map((item) => h('label', { key: item.uid, className: 'ms2-savedRow' },
                h('div', { className: 'ms2-savedMain' },
                  h('input', { type: 'checkbox', checked: selected.has(item.uid), onChange: () => toggle(item.uid) }),
                  h('strong', null, item.title || item.className),
                  h('code', null, item.className),
                  h('span', { className: 'ms2-hint' }, poolNameOf(item)),
                ),
              ))),
            ),
        ),
        confirmDelete ? h(Modal, { title: t('batch.delete'), onClose: () => setConfirmDelete(false) },
          h(React.Fragment, null,
            h('p', null, fill(t('batch.deleteConfirm'), { count: selectedItems.length })),
            h('div', { className: 'ms2-modalActions' },
              h('button', { type: 'button', className: 'ms2-btn', onClick: () => setConfirmDelete(false) }, t('common.cancel')),
              h('button', { type: 'button', className: 'ms2-btn danger', onClick: deleteSelected }, t('batch.delete')),
            ),
          ),
        ) : null,
      )
    }

    function CardsPage({ t, drafts, presets, project, state, images, onChange, onKeywordsChange, onVariablesChange, onPowersChange, onTipsChange, settings, onSettings, onGenerate, onCreatePool, onDeletePool, busy, onGenerateFromDesign }) {
      onKeywordsChange = onKeywordsChange || (() => {})
      onVariablesChange = onVariablesChange || (() => {})
      onPowersChange = onPowersChange || (() => {})
      onTipsChange = onTipsChange || (() => {})
      const [mode, setMode] = useState('library')
      const [selected, setSelected] = useState(null)
      const [query, setQuery] = useState('')
      const [rarity, setRarity] = useState('all')
      const [type, setType] = useState('all')
      const [poolKind, setPoolKind] = useState('all')
      const [poolName, setPoolName] = useState('all')
      const [presetDraft, setPresetDraft] = useState(null)
      const [editing, setEditing] = useState(false)
      const [showUpgraded, setShowUpgraded] = useState(false)
      const [detailUpgraded, setDetailUpgraded] = useState(false)
      const [view, setView] = useCardView()
      const [detailVisible, setDetailVisible] = useState(true)
      const [keywordEditor, setKeywordEditor] = useState(null)
      const [variableEditor, setVariableEditor] = useState(null)
      const [tipEditor, setTipEditor] = useState(null)
      const [powerEditor, setPowerEditor] = useState(null)
      const items = drafts.cards || []
      const keywordDrafts = drafts.keywords || []
      const variableDrafts = drafts.variables || []
      const tipDrafts = drafts.tips || []
      const powerDrafts = drafts.powers || []
      const projectCards = project.cards || []
      const draftClasses = new Set(items.map((item) => item.className))
      const keywordIndex = useMemo(() => keywordLibraryIndex(project, keywordDrafts), [project.keywordLibrary, keywordDrafts])
      const cards = useMemo(() => [
        ...items.map((item) => ({ ...normalizeCard(item), image: item.image || item.portrait || '', implemented: projectCards.some((entry) => entry.className === item.className) })),
        ...projectCards.filter((entry) => !draftClasses.has(entry.className)).map((entry) => ({
          ...entry, draw: entry.draw ?? entry.cards ?? 0, uid: `impl:${entry.className}`, implemented: true, enabled: true,
        })),
      ], [items, projectCards])
      const cardPools = project.cardPools || []
      const poolKindByClass = useMemo(() => new Map(cardPools.map((pool) => [pool.className, pool.kind])), [cardPools])
      const poolKindFor = (card) => poolKindByClass.get(card.pool) || 'other'
      const cardPoolOptions = cardPools.map((pool) => pool.className)
      const cardPoolLabels = Object.fromEntries(cardPools.map((pool) => [pool.className, `${pool.className} · ${poolKindLabel(t, 'card', pool.kind)}`]))
      const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase()
        return cards
          .filter((card) => (rarity === 'all' || card.rarity === rarity) && (type === 'all' || card.type === type))
          .filter((card) => poolKind === 'all' || poolKindFor(card) === poolKind)
          .filter((card) => poolName === 'all' || card.pool === poolName)
          .filter((card) => !needle || `${card.title} ${card.className} ${card.pool || ''} ${card.description || ''} ${card.descriptionPlain || ''} ${card.descriptionUpgraded || ''}`.toLowerCase().includes(needle))
          .sort((left, right) => (RARITY_RANK[left.rarity] ?? 9) - (RARITY_RANK[right.rarity] ?? 9) || String(left.title || left.className).localeCompare(String(right.title || right.className), 'zh-CN'))
      }, [cards, query, rarity, type, poolKind, poolName, poolKindByClass])
      const current = cards.find((item) => item.uid === selected) || null
      useEffect(() => {
        if (selected && !cards.some((item) => item.uid === selected)) setSelected(null)
      }, [cards, selected])
      useEffect(() => {
        if (!selected && filtered.length > 0) setSelected(filtered[0].uid)
      }, [filtered, selected])
      useEffect(() => {
        if (selected) setDetailUpgraded(showUpgraded)
      }, [selected])
      const startPreset = (key) => {
        const archetype = presets[key] || presets.blank
        const card = normalizeCard({ ...archetype.card, uid: uid(), className: uniqueClassName(archetype.card.className, [...items, ...projectCards]) })
        card.description = generateCardDescription(card)
        setPresetDraft(card)
        setEditing(false)
        setMode('preset')
      }
      const savePreset = () => {
        if (!presetDraft) return
        const card = { ...presetDraft }
        card.description = card.descriptionManual ? card.description : generateCardDescription(card)
        if (!card.description) card.description = generateCardDescription(card)
        const exists = items.some((item) => item.uid === card.uid)
        onChange(exists ? items.map((item) => item.uid === card.uid ? card : item) : [...items, card])
        setSelected(card.uid)
        setMode('library')
        setPresetDraft(null)
        setEditing(false)
      }
      const editCurrent = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        setPresetDraft(normalizeCard(current))
        setEditing(true)
        setMode('preset')
      }
      const remove = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        onChange(items.filter((item) => item.uid !== current.uid))
        setSelected(null)
      }
      const duplicate = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        const copy = { ...normalizeCard(current), uid: uid(), className: uniqueClassName(current.className, [...items, ...projectCards]) }
        onChange([...items, copy])
        setSelected(copy.uid)
      }
      const importCard = () => {
        if (!current || !String(current.uid).startsWith('impl:')) return
        const copy = normalizeCard({
          ...current,
          uid: uid(),
          className: uniqueClassName(`${current.className}Draft`, [...items, ...projectCards]),
          title: `${current.title} ${t('card.duplicateSuffix')}`,
          description: current.description || '',
          descriptionManual: true,
          portrait: current.image || '',
          damage: current.damage ?? 0,
          block: current.block ?? 0,
          draw: current.cards ?? 0,
          powers: current.powers || [],
        })
        onChange([...items, copy])
        setSelected(copy.uid)
      }
      const attachKeyword = (card, target, ref) => {
        const field = { base: 'keywords', added: 'upgradeKeywordsAdded', removed: 'upgradeKeywordsRemoved' }[target]
        const next = { ...card, [field]: [...new Set([...(card[field] || []), ref])] }
        if (target === 'base') {
          next.upgradeKeywordsAdded = (card.upgradeKeywordsAdded || []).filter((entry) => entry !== ref)
          next.upgradeKeywordsRemoved = (card.upgradeKeywordsRemoved || []).filter((entry) => entry !== ref)
        } else if (target === 'added') {
          next.keywords = (card.keywords || []).filter((entry) => entry !== ref)
          next.upgradeKeywordsRemoved = (card.upgradeKeywordsRemoved || []).filter((entry) => entry !== ref)
        } else {
          next.keywords = [...new Set([...(card.keywords || []), ref])]
        }
        return next
      }
      const saveKeywordEditor = () => {
        if (!keywordEditor) return
        const value = keywordEditor.value
        const exists = keywordDrafts.some((entry) => entry.uid === value.uid)
        onKeywordsChange(exists ? keywordDrafts.map((entry) => entry.uid === value.uid ? value : entry) : [...keywordDrafts, value])
        if (keywordEditor.applyTo && presetDraft) {
          setPresetDraft(attachKeyword(presetDraft, keywordEditor.applyTo, `${value.className}.${value.fieldName}`))
        }
        setKeywordEditor(null)
      }
      const saveVariableEditor = () => {
        if (!variableEditor) return
        const value = variableEditor.value
        const exists = variableDrafts.some((entry) => entry.uid === value.uid)
        onVariablesChange(exists ? variableDrafts.map((entry) => entry.uid === value.uid ? value : entry) : [...variableDrafts, value])
        if (variableEditor.applyTo && presetDraft) {
          setPresetDraft({ ...presetDraft, dynamicVars: [...(presetDraft.dynamicVars || []), { className: value.className, key: value.key, value: Number(value.value) || 0, upgrade: 0 }] })
        }
        setVariableEditor(null)
      }
      const saveTipEditor = () => {
        if (!tipEditor) return
        const value = tipEditor.value
        const exists = tipDrafts.some((entry) => entry.uid === value.uid)
        onTipsChange(exists ? tipDrafts.map((entry) => entry.uid === value.uid ? value : entry) : [...tipDrafts, value])
        if (tipEditor.applyTo && presetDraft) {
          const ref = `custom:${value.key}`
          setPresetDraft({ ...presetDraft, hoverTips: [...new Set([...(presetDraft.hoverTips || []), ref])] })
        }
        setTipEditor(null)
      }
      const savePowerEditor = () => {
        if (!powerEditor) return
        const value = powerEditor.value
        const exists = powerDrafts.some((entry) => entry.uid === value.uid)
        onPowersChange(exists ? powerDrafts.map((entry) => entry.uid === value.uid ? value : entry) : [...powerDrafts, value])
        if (powerEditor.applyTo && presetDraft) {
          setPresetDraft({ ...presetDraft, powers: [...(presetDraft.powers || []), { name: value.className, amount: 1, upgrade: 0, target: 'enemy' }] })
        }
        setPowerEditor(null)
      }
      return h('div', { className: 'ms2-page' },
        h(PageHeader, {
          t,
          title: t('tab.cards'),
          hint: `${fill(t('card.count'), { count: cards.length })} · ${fill(t('page.filtered'), { count: filtered.length })} · ${t('page.count')}`,
          actions: h('div', { className: 'ms2-actionsRow' },
            h('div', { className: 'ms2-subtabs' },
              h('button', { type: 'button', className: mode === 'library' ? 'is-active' : '', onClick: () => setMode('library') }, h(Icon, { name: 'library', size: 14 }), t('page.library')),
              h('button', { type: 'button', className: mode === 'preset' ? 'is-active' : '', onClick: () => { if (!presetDraft) startPreset('blank'); else setMode('preset') } }, h(Icon, { name: 'plus', size: 14 }), t('card.newPreset')),
              h('button', { type: 'button', className: mode === 'keywords' ? 'is-active' : '', onClick: () => setMode('keywords') }, h(Icon, { name: 'scroll', size: 14 }), t('card.keywordLibrary')),
              h('button', { type: 'button', className: mode === 'pools' ? 'is-active' : '', onClick: () => setMode('pools') }, h(Icon, { name: 'package', size: 14 }), t('pool.subtab')),
            ),
            mode === 'library' ? h('div', { className: 'ms2-presetRow' }, Object.entries(presets).map(([key, preset]) => h('button', { key, type: 'button', className: 'ms2-chip', onClick: () => startPreset(key) }, preset.label))) : null,
            h(DesignGenButton, { t, kind: 'cards', onGenerateFromDesign }),
          ),
        }),
        mode === 'pools'
          ? h(PoolsAndBatchPage, {
            t, kind: 'cards', items: drafts.cards || [], pools: project.cardPools || [],
            onChangeItems: onChange, onCreatePool, onDeletePool, busy, defaultPoolLabel: t('pool.default'),
          })
          : mode === 'keywords'
          ? h(KeywordLibraryPage, {
            t, project, keywords: keywordDrafts, variables: variableDrafts, tips: tipDrafts,
            onKeywordsChange, onVariablesChange, onTipsChange,
            onNewKeyword: () => newKeywordDraft(project.modId), onNewVariable: newVariableDraft, onNewTip: () => newTipDraft(project.modId),
          })
          : mode === 'preset' && presetDraft
            ? h(CardPresetForm, {
              t, draft: presetDraft, setDraft: setPresetDraft, project, images, settings, onSettings, onSave: savePreset, onCancel: () => { setMode('library'); setPresetDraft(null) }, editing,
              keywordIndex, keywords: keywordDrafts, variables: variableDrafts, tips: tipDrafts, powers: powerDrafts,
              onNewKeyword: (applyTo) => setKeywordEditor({ value: newKeywordDraft(project.modId), applyTo }),
              onNewVariable: () => setVariableEditor({ value: newVariableDraft(), applyTo: true }),
              onNewTip: () => setTipEditor({ value: newTipDraft(project.modId), applyTo: true }),
              onNewPower: () => setPowerEditor({ value: newInlinePower(), applyTo: true }),
            })
            : h(React.Fragment, null,
              h('div', { className: 'ms2-poolSummary' },
                CARD_POOL_KINDS.slice(1).map((kind) => h('button', {
                  key: kind, type: 'button', className: `ms2-poolChip${poolKind === kind ? ' is-active' : ''}`,
                  onClick: () => setPoolKind(poolKind === kind ? 'all' : kind),
                }, `${poolKindLabel(t, 'card', kind)} · ${cards.filter((card) => poolKindFor(card) === kind).length}`)),
              ),
              h('div', { className: 'ms2-toolbar' },
                h('div', { className: 'ms2-search' }, h(Icon, { name: 'search', size: 15 }), h('input', { className: 'ms2-input', placeholder: t('card.search'), value: query, onChange: (event) => setQuery(event.target.value) })),
                h(SelectInput, { value: rarity, options: ['all', ...CARD_RARITIES], labels: { all: t('card.rarityAll'), ...RARITY_LABEL }, onChange: (event) => setRarity(event.target.value) }),
                h(SelectInput, { value: type, options: ['all', ...CARD_TYPES], labels: { all: t('card.typeAll'), ...TYPE_LABEL }, onChange: (event) => setType(event.target.value) }),
                h(SelectInput, { value: poolKind, options: CARD_POOL_KINDS, labels: Object.fromEntries(CARD_POOL_KINDS.map((kind) => [kind, poolKindLabel(t, 'card', kind)])), onChange: (event) => setPoolKind(event.target.value) }),
                cardPoolOptions.length > 0 ? h(SelectInput, { value: poolName, options: ['all', ...cardPoolOptions], labels: { all: t('card.poolAll'), ...cardPoolLabels }, onChange: (event) => setPoolName(event.target.value) }) : null,
                h('span', { className: 'ms2-toolbarLabel' }, t('card.libraryUpgrade')),
                h('div', { className: 'ms2-segmented' },
                  h('button', { type: 'button', className: showUpgraded ? '' : 'is-active', onClick: () => setShowUpgraded(false) }, t('card.upgradeBefore')),
                  h('button', { type: 'button', className: showUpgraded ? 'is-active' : '', onClick: () => setShowUpgraded(true) }, t('card.upgradeAfter')),
                ),
                h('span', { className: 'ms2-toolbarLabel' }, t('card.view')),
                h('div', { className: 'ms2-segmented ms2-viewSwitch' },
                  CARD_VIEWS.map(([value, labelKey, iconName]) => h('button', {
                    key: value, type: 'button', className: view === value ? 'is-active' : '', onClick: () => setView(value), title: t(labelKey),
                  }, h(Icon, { name: iconName === 'library' ? 'scroll' : 'cards', size: 13 }), h('span', null, t(labelKey)))),
                ),
                h('button', { type: 'button', className: 'ms2-iconBtn', title: t('card.detail'), onClick: () => setDetailVisible((value) => !value) }, h(Icon, { name: detailVisible ? 'eye' : 'library', size: 15 })),
              ),
              h('div', { className: `ms2-library${detailVisible ? '' : ' no-detail'}` },
                view === 'list'
                  ? h('div', { className: 'ms2-cardList' }, filtered.length === 0 ? h(Empty, { t }) : filtered.map((card) => h(CardListTile, {
                    key: card.uid, t, card, selected: card.uid === selected, upgraded: showUpgraded, keywordIndex,
                    status: statusFor(state, 'cards', card.className, Boolean(card.uid && !String(card.uid).startsWith('impl:'))),
                    onClick: () => setSelected(card.uid),
                  })))
                  : h('div', { className: `ms2-grid cards view-${view}` }, filtered.length === 0 ? h(Empty, { t }) : filtered.map((card) => h(CardViewTile, {
                    key: card.uid, t, card, size: view, selected: card.uid === selected, upgraded: showUpgraded, keywordIndex,
                    status: statusFor(state, 'cards', card.className, Boolean(card.uid && !String(card.uid).startsWith('impl:'))),
                    onClick: () => setSelected(card.uid),
                  }))),
                h('div', { className: 'ms2-detailPane' }, h(CardDetail, {
                  t, card: current, state, project, showUpgraded: detailUpgraded, onToggleUpgrade: setDetailUpgraded, keywordIndex, variables: variableDrafts,
                  onEdit: editCurrent, onImport: importCard, onDelete: remove, onDuplicate: duplicate, onGenerate,
                })),
              ),
            ),
        keywordEditor ? h(Modal, { title: t('card.newKeyword'), onClose: () => setKeywordEditor(null), wide: true },
          h('div', { className: 'ms2-fields' },
            h(FieldRow, { label: t('card.keywordHolder') }, h(TextInput, { value: keywordEditor.value.className || '', onChange: (event) => setKeywordEditor({ ...keywordEditor, value: { ...keywordEditor.value, className: event.target.value } }) })),
            h(FieldRow, { label: t('card.keywordField') }, h(TextInput, { value: keywordEditor.value.fieldName || '', onChange: (event) => setKeywordEditor({ ...keywordEditor, value: { ...keywordEditor.value, fieldName: event.target.value } }) })),
            h(FieldRow, { label: t('card.keywordKey') }, h(TextInput, { value: keywordEditor.value.key || '', onChange: (event) => setKeywordEditor({ ...keywordEditor, value: { ...keywordEditor.value, key: event.target.value } }) })),
            h(FieldRow, { label: t('card.keywordLabel') }, h(TextInput, { value: keywordEditor.value.label || '', onChange: (event) => setKeywordEditor({ ...keywordEditor, value: { ...keywordEditor.value, label: event.target.value } }) })),
            h(FieldRow, { label: t('card.keywordPosition') }, h(SelectInput, { value: keywordEditor.value.position || 'before', options: ['before', 'after'], labels: { before: t('card.positionBefore'), after: t('card.positionAfter') }, onChange: (event) => setKeywordEditor({ ...keywordEditor, value: { ...keywordEditor.value, position: event.target.value } }) })),
            h(FieldRow, { label: t('card.keywordDescription'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 4, value: keywordEditor.value.description || '', onChange: (event) => setKeywordEditor({ ...keywordEditor, value: { ...keywordEditor.value, description: event.target.value } }) })),
          ),
          h('div', { className: 'ms2-modalActions' },
            h('button', { type: 'button', className: 'ms2-btn', onClick: () => setKeywordEditor(null) }, t('common.cancel')),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: saveKeywordEditor }, h(Icon, { name: 'save', size: 14 }), t('common.save')),
          ),
        ) : null,
        variableEditor ? h(Modal, { title: t('card.newVariable'), onClose: () => setVariableEditor(null), wide: true },
          h('div', { className: 'ms2-fields' },
            h(FieldRow, { label: t('card.varClass') }, h(TextInput, { value: variableEditor.value.className || '', onChange: (event) => setVariableEditor({ ...variableEditor, value: { ...variableEditor.value, className: event.target.value } }) })),
            h(FieldRow, { label: t('card.varKey') }, h(TextInput, { value: variableEditor.value.key || '', onChange: (event) => setVariableEditor({ ...variableEditor, value: { ...variableEditor.value, key: event.target.value } }) })),
            h(FieldRow, { label: t('card.keywordLabel') }, h(TextInput, { value: variableEditor.value.label || '', onChange: (event) => setVariableEditor({ ...variableEditor, value: { ...variableEditor.value, label: event.target.value } }) })),
            h(FieldRow, { label: t('card.varValue') }, h(NumberInput, { value: variableEditor.value.value ?? 0, onChange: (event) => setVariableEditor({ ...variableEditor, value: { ...variableEditor.value, value: Number(event.target.value) } }) })),
            h(FieldRow, { label: t('card.varDescription'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 4, value: variableEditor.value.description || '', onChange: (event) => setVariableEditor({ ...variableEditor, value: { ...variableEditor.value, description: event.target.value } }) })),
          ),
          h('div', { className: 'ms2-modalActions' },
            h('button', { type: 'button', className: 'ms2-btn', onClick: () => setVariableEditor(null) }, t('common.cancel')),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: saveVariableEditor }, h(Icon, { name: 'save', size: 14 }), t('common.save')),
          ),
        ) : null,
        tipEditor ? h(Modal, { title: t('card.newTip'), onClose: () => setTipEditor(null), wide: true },
          h('div', { className: 'ms2-fields' },
            h(FieldRow, { label: t('card.tipKey') }, h(TextInput, { value: tipEditor.value.key || '', onChange: (event) => setTipEditor({ ...tipEditor, value: { ...tipEditor.value, key: event.target.value } }) })),
            h(FieldRow, { label: t('card.tipLabel') }, h(TextInput, { value: tipEditor.value.label || '', onChange: (event) => setTipEditor({ ...tipEditor, value: { ...tipEditor.value, label: event.target.value } }) })),
            h(FieldRow, { label: t('card.tipDescription'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 4, value: tipEditor.value.description || '', onChange: (event) => setTipEditor({ ...tipEditor, value: { ...tipEditor.value, description: event.target.value } }) })),
            h('p', { className: 'ms2-hint ms2-full' }, t('card.tipHint')),
          ),
          h('div', { className: 'ms2-modalActions' },
            h('button', { type: 'button', className: 'ms2-btn', onClick: () => setTipEditor(null) }, t('common.cancel')),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: saveTipEditor }, h(Icon, { name: 'save', size: 14 }), t('common.save')),
          ),
        ) : null,
        powerEditor ? h(Modal, { title: t('card.addPowerInline'), onClose: () => setPowerEditor(null), wide: true },
          h('div', { className: 'ms2-fields' },
            h(FieldRow, { label: t('field.className') }, h(TextInput, { value: powerEditor.value.className || '', onChange: (event) => setPowerEditor({ ...powerEditor, value: { ...powerEditor.value, className: event.target.value } }) })),
            h(FieldRow, { label: t('field.title') }, h(TextInput, { value: powerEditor.value.title || '', onChange: (event) => setPowerEditor({ ...powerEditor, value: { ...powerEditor.value, title: event.target.value } }) })),
            h(FieldRow, { label: t('power.type') }, h(SelectInput, { value: powerEditor.value.powerType || 'Buff', options: POWER_TYPES, onChange: (event) => setPowerEditor({ ...powerEditor, value: { ...powerEditor.value, powerType: event.target.value } }) })),
            h(FieldRow, { label: t('power.stack') }, h(SelectInput, { value: powerEditor.value.stackType || 'Counter', options: STACK_TYPES, onChange: (event) => setPowerEditor({ ...powerEditor, value: { ...powerEditor.value, stackType: event.target.value } }) })),
            h(FieldRow, { label: t('field.description'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 3, value: powerEditor.value.description || '', onChange: (event) => setPowerEditor({ ...powerEditor, value: { ...powerEditor.value, description: event.target.value } }) })),
            h('p', { className: 'ms2-hint ms2-full' }, t('card.addPowerInlineHint')),
          ),
          h('div', { className: 'ms2-modalActions' },
            h('button', { type: 'button', className: 'ms2-btn', onClick: () => setPowerEditor(null) }, t('common.cancel')),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: savePowerEditor }, h(Icon, { name: 'save', size: 14 }), t('common.save')),
          ),
        ) : null,
      )
    }

    /* ------------------------------------------------------------------ */
    /* Powers                                                             */
    /* ------------------------------------------------------------------ */

    function PowerPresetForm({ t, draft, setDraft, project, images, onSave, onCancel, editing }) {
      const set = (patch) => setDraft({ ...draft, ...patch })
      return h('div', { className: 'ms2-presetGrid' },
        h('div', { className: 'ms2-presetMain' },
          h('div', { className: 'ms2-card ms2-form' },
            h('div', { className: 'ms2-cardTitle' }, h(Icon, { name: 'power', size: 16 }), t('power.presetTitle')),
            h('div', { className: 'ms2-fields' },
              h(FieldRow, { label: t('field.className') }, h(TextInput, { value: draft.className, onChange: (event) => set({ className: event.target.value }) })),
              h(FieldRow, { label: t('field.title') }, h(TextInput, { value: draft.title, onChange: (event) => set({ title: event.target.value }) })),
              h(FieldRow, { label: t('power.type') }, h(SelectInput, { value: draft.powerType, options: POWER_TYPES, onChange: (event) => set({ powerType: event.target.value }) })),
              h(FieldRow, { label: t('power.stack') }, h(SelectInput, { value: draft.stackType, options: STACK_TYPES, onChange: (event) => set({ stackType: event.target.value }) })),
              h(FieldRow, { label: t('power.instance') }, h(SelectInput, { value: draft.instanceType, options: INSTANCE_TYPES, onChange: (event) => set({ instanceType: event.target.value }) })),
            ),
            h(ImageInput, { label: t('power.icon'), value: draft.icon || '', images, listId: 'ms2-power-icon-images', onChange: (value) => set({ icon: value }) }),
            h(ImagePreview, { path: draft.icon, emptyText: t('power.icon') }),
            h(ImageInput, { label: t('power.bigIcon'), value: draft.bigIcon || '', images, listId: 'ms2-power-big-images', onChange: (value) => set({ bigIcon: value }) }),
            h(ImagePreview, { path: draft.bigIcon, emptyText: t('power.bigIcon') }),
            h(FieldRow, { label: t('field.description'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 4, value: draft.description || '', onChange: (event) => set({ description: event.target.value }) })),
            h(FieldRow, { label: t('power.smartDescription'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 3, value: draft.smartDescription || '', onChange: (event) => set({ smartDescription: event.target.value }) })),
            h(FieldRow, { label: t('power.remoteDescription'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 3, value: draft.remoteDescription || '', onChange: (event) => set({ remoteDescription: event.target.value }) })),
            h('p', { className: 'ms2-hint' }, `${project.modId || 'Mod'}/localization/zhs/powers.json`),
            h(Check, { label: t('field.enabled'), checked: draft.enabled !== false, onChange: (value) => set({ enabled: value }) }),
            !isValidClass(draft.className) ? h('p', { className: 'ms2-errorText' }, t('card.invalidClass')) : null,
            h('div', { className: 'ms2-formActions' },
              onCancel ? h('button', { type: 'button', className: 'ms2-btn', onClick: onCancel }, t('common.cancel')) : null,
              h('button', { type: 'button', className: 'ms2-btn accent', disabled: !isValidClass(draft.className), onClick: onSave }, h(Icon, { name: 'save', size: 14 }), editing ? t('common.save') : t('power.saveToLibrary')),
            ),
          ),
        ),
        h('aside', { className: 'ms2-presetSide' },
          h('div', { className: 'ms2-liveCard' },
            h('div', { className: 'ms2-liveArt tall' }, powerIconImage(draft.icon)),
            h('div', { className: 'ms2-liveBody' },
              h('strong', null, draft.title || draft.className),
              h('span', { className: 'ms2-cardMeta' }, `${draft.powerType} · ${draft.stackType}`),
              h('p', { className: 'ms2-liveText' }, (draft.smartDescription ? richPowerText(draft, true) : richPowerText(draft)) ? h(RichText, { text: draft.smartDescription ? richPowerText(draft, true) : richPowerText(draft) }) : '—'),
            ),
          ),
          h('div', { className: 'ms2-hint ms2-presetNote' }, t('power.presetDesc')),
        ),
      )
    }

    function PowersPage({ onGenerateFromDesign,  t, drafts, project, state, images, onChange, onGenerate }) {
      const [mode, setMode] = useState('library')
      const [selected, setSelected] = useState(null)
      const [query, setQuery] = useState('')
      const [presetDraft, setPresetDraft] = useState(null)
      const [editing, setEditing] = useState(false)
      const items = drafts.powers || []
      const projectPowers = project.powers || []
      const draftClasses = new Set(items.map((item) => item.className))
      const powers = useMemo(() => [
        ...items.map((item) => ({ ...newPower(), ...item, image: item.image || item.icon || '', isDraft: true })),
        ...projectPowers.filter((entry) => !draftClasses.has(entry.className)).map((entry) => ({ ...entry, uid: `impl:${entry.className}`, isDraft: false })),
      ], [items, projectPowers])
      const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase()
        return powers.filter((power) => !needle || `${power.title} ${power.className} ${power.description || ''} ${power.descriptionPlain || ''} ${power.smartDescriptionPlain || ''} ${power.remoteDescription || ''}`.toLowerCase().includes(needle))
          .sort((left, right) => String(left.title || left.className).localeCompare(String(right.title || right.className), 'zh-CN'))
      }, [powers, query])
      const current = powers.find((item) => item.uid === selected) || null
      useEffect(() => { if (selected && !powers.some((item) => item.uid === selected)) setSelected(null) }, [powers, selected])
      useEffect(() => { if (!selected && filtered.length > 0) setSelected(filtered[0].uid) }, [filtered, selected])
      const start = () => { setPresetDraft({ ...newPower(), uid: uid(), className: uniqueClassName('NewPower', [...items, ...projectPowers]) }); setEditing(false); setMode('preset') }
      const save = () => {
        if (!presetDraft) return
        const exists = items.some((item) => item.uid === presetDraft.uid)
        onChange(exists ? items.map((item) => item.uid === presetDraft.uid ? presetDraft : item) : [...items, presetDraft])
        setSelected(presetDraft.uid); setMode('library'); setPresetDraft(null); setEditing(false)
      }
      const edit = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        setPresetDraft({ ...newPower(), ...current }); setEditing(true); setMode('preset')
      }
      const remove = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        onChange(items.filter((item) => item.uid !== current.uid)); setSelected(null)
      }
      const duplicate = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        const copy = { ...newPower(), ...current, uid: uid(), className: uniqueClassName(current.className, [...items, ...projectPowers]) }
        onChange([...items, copy]); setSelected(copy.uid)
      }
      const importPower = () => {
        if (!current || !String(current.uid).startsWith('impl:')) return
        const copy = { ...newPower(), ...current, uid: uid(), className: uniqueClassName(`${current.className}Draft`, [...items, ...projectPowers]), title: `${current.title} ${t('card.duplicateSuffix')}`, icon: current.icon || '', bigIcon: current.bigIcon || '' }
        onChange([...items, copy]); setSelected(copy.uid)
      }
      return h('div', { className: 'ms2-page' },
        h(PageHeader, {
          t, title: t('tab.powers'), hint: `${fill(t('power.count'), { count: powers.length })} · ${fill(t('page.filtered'), { count: filtered.length })}`,
          actions: h('div', { className: 'ms2-actionsRow' },
            h(SubTabs, { t, value: mode, onChange: (value) => { if (value === 'preset' && !presetDraft) start(); else setMode(value) }, presetLabel: t('power.newPreset') }),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: start }, h(Icon, { name: 'plus', size: 14 }), t('power.newPreset')),
            h(DesignGenButton, { t, kind: 'powers', onGenerateFromDesign }),
          ),
        }),
        mode === 'preset' && presetDraft
          ? h(PowerPresetForm, { t, draft: presetDraft, setDraft: setPresetDraft, project, images, onSave: save, onCancel: () => { setMode('library'); setPresetDraft(null) }, editing })
          : h(React.Fragment, null,
            h('div', { className: 'ms2-toolbar' }, h('div', { className: 'ms2-search' }, h(Icon, { name: 'search', size: 15 }), h('input', { className: 'ms2-input', placeholder: t('power.search'), value: query, onChange: (event) => setQuery(event.target.value) }))),
            h('div', { className: 'ms2-library' },
              h('div', { className: 'ms2-grid powers' }, filtered.length === 0 ? h(Empty, { t }) : filtered.map((power) => h('button', {
                key: power.uid, type: 'button', className: `ms2-powerTile${power.uid === selected ? ' is-selected' : ''}`, onClick: () => setSelected(power.uid),
              },
                h('div', { className: 'ms2-powerIcon' }, powerIconImage(power.image)),
                h('div', { className: 'ms2-powerBody' },
                  h('strong', { title: power.title || power.className }, power.title || power.className),
                  h('span', { className: 'ms2-cardMeta', title: `${power.powerType || 'Buff'} · ${power.stackType || 'Counter'}` }, `${power.powerType || 'Buff'} · ${power.stackType || 'Counter'}`),
                  h(StatusDot, { t, status: statusFor(state, 'powers', power.className, Boolean(power.uid && !String(power.uid).startsWith('impl:'))) }),
                ),
              ))),
              h('div', { className: 'ms2-detailPane' },
                current ? h('div', { className: 'ms2-detail' },
                  h('div', { className: 'ms2-detailArt square' }, powerIconImage(current.image)),
                  h('div', { className: 'ms2-detailHead' }, h('h3', null, current.title || current.className), h('div', { className: 'ms2-pills' },
                    h('span', { className: 'ms2-pill' }, current.powerType || 'Buff'),
                    h('span', { className: 'ms2-pill muted' }, current.stackType || 'Counter'),
                    current.instanceType && current.instanceType !== 'None' ? h('span', { className: 'ms2-pill muted' }, current.instanceType) : null,
                    h(StatusDot, { t, status: statusFor(state, 'powers', current.className, Boolean(current.uid && !String(current.uid).startsWith('impl:'))) }),
                  )),
                  h('p', { className: 'ms2-desc' }, plainPowerText(current) ? h(RichText, { text: richPowerText(current) }) : '—'),
                  current.smartDescription ? h('div', { className: 'ms2-smart' }, h('strong', null, t('power.smartDescription')), h('p', null, h(RichText, { text: richPowerText(current, true) }))) : null,
                  current.remoteDescription ? h('div', { className: 'ms2-smart' }, h('strong', null, t('power.remoteDescription')), h('p', null, h(RichText, { text: cleanRichText(String(current.remoteDescription).replace(/\{Amount\}/g, `[blue]${Number(current.amount) > 0 ? current.amount : 'X'}[/blue]`)) }))) : null,
                  h('div', { className: 'ms2-kvs' },
                    current.image ? h('div', { className: 'ms2-kv' }, h('span', null, t('power.icon')), h('code', null, current.image)) : null,
                    current.localizationKey ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.localization')), h('code', null, current.localizationKey)) : null,
                    current.file ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.sourceCode')), h('code', null, `${current.file}:${current.line}`)) : null,
                  ),
                  h('div', { className: 'ms2-detailActions' },
                    current.isDraft ? h('button', { type: 'button', className: 'ms2-btn accent', onClick: edit }, h(Icon, { name: 'edit', size: 14 }), t('power.editPreset')) : null,
                    current.isDraft ? h(GenerateButton, { t, kind: 'powers', preset: current, onGenerate }) : null,
                    current.isDraft ? h('button', { type: 'button', className: 'ms2-btn', onClick: duplicate }, h(Icon, { name: 'copy', size: 14 }), t('collection.duplicate')) : null,
                    current.isDraft ? h('button', { type: 'button', className: 'ms2-btn danger', onClick: remove }, h(Icon, { name: 'trash', size: 14 }), t('collection.delete')) : null,
                    !current.isDraft ? h('button', { type: 'button', className: 'ms2-btn accent', onClick: importPower }, h(Icon, { name: 'plus', size: 14 }), t('power.createDraft')) : null,
                  ),
                ) : h(Empty, { t }, t('common.select')),
              ),
            ),
          ),
      )
    }

    /* ------------------------------------------------------------------ */
    /* Relics                                                             */
    /* ------------------------------------------------------------------ */

    function RelicPreview({ t, relic }) {
      const description = richRelicText(relic)
      return h('div', { className: 'ms2-liveCard relic' },
        h('div', { className: 'ms2-liveArt square' }, powerIconImage(relic.icon)),
        h('div', { className: 'ms2-liveBody' },
          h('strong', null, relic.title || relic.className || t('relic.presetTitle')),
          h('span', { className: 'ms2-cardMeta' }, rarityLabel(relic.rarity)),
          h('p', { className: 'ms2-liveText' }, description ? h(RichText, { text: description }) : t('relic.fieldsHint')),
          relic.flavor ? h('p', { className: 'ms2-liveFlavor' }, relic.flavor) : null,
          h('span', { className: 'ms2-liveHint' }, t('card.preview')),
        ),
      )
    }

    function RelicPresetForm({ t, draft, setDraft, project, images, variables, tips, onNewVariable, onNewTip, onSave, onCancel, editing }) {
      const generated = generateRelicDescription(draft)
      const description = draft.descriptionManual ? draft.description : generated
      const set = (patch) => setDraft({ ...draft, ...patch })
      const [semanticText, setSemanticText] = useState(() => semanticEffectsToText(draft.semanticEffects))
      useEffect(() => { setSemanticText(semanticEffectsToText(draft.semanticEffects)) }, [draft.uid])
      const variableOptions = useMemo(() => {
        const map = new Map()
        for (const variable of project.keywordLibrary?.variables || []) {
          if (variable.className) map.set(variable.className, { className: variable.className, key: variable.key, label: variable.label })
        }
        for (const variable of variables || []) {
          if (variable.className) map.set(variable.className, { className: variable.className, key: variable.key, label: variable.label || variable.className })
        }
        return [...map.values()].sort((left, right) => left.className.localeCompare(right.className))
      }, [project.keywordLibrary, variables])
      const setVariable = (index, patch) => {
        const next = [...(draft.dynamicVars || [])]
        next[index] = { ...next[index], ...patch }
        set({ dynamicVars: next })
      }
      const powerOptions = useMemo(() => {
        const names = new Set(COMMON_POWERS)
        for (const power of project.powers || []) names.add(power.className)
        return [...names].sort()
      }, [project.powers])
      const tipOptions = useMemo(() => [
        ...HOVER_TIP_OPTIONS,
        ...(tips || []).filter((entry) => entry.key).map((entry) => [`custom:${entry.key}`, entry.label || entry.key]),
      ], [tips])
      return h('div', { className: 'ms2-presetGrid' },
        h('div', { className: 'ms2-presetMain' },
          h('div', { className: 'ms2-card ms2-form' },
            h('div', { className: 'ms2-cardTitle' }, h(Icon, { name: 'relic', size: 16 }), t('relic.presetTitle')),
            h('div', { className: 'ms2-fields' },
              h(FieldRow, { label: t('field.className') }, h(TextInput, { value: draft.className, onChange: (event) => set({ className: event.target.value }) })),
              h(FieldRow, { label: t('field.title') }, h(TextInput, { value: draft.title, onChange: (event) => set({ title: event.target.value }) })),
              h(FieldRow, { label: t('field.rarity') }, h(SelectInput, { value: draft.rarity, options: RELIC_RARITIES, labels: RARITY_LABEL, onChange: (event) => set({ rarity: event.target.value }) })),
              h(FieldRow, { label: t('field.pool') }, h(TextInput, { value: draft.pool || '', onChange: (event) => set({ pool: event.target.value }) })),
              h(FieldRow, { label: t('relic.effect') }, h(SelectInput, { value: draft.effect, options: RELIC_EFFECTS, labels: EFFECT_LABEL, onChange: (event) => set({ effect: event.target.value }) })),
              h(FieldRow, { label: t('relic.value') }, h(NumberInput, { min: 1, value: draft.value ?? 1, onChange: (event) => set({ value: Number(event.target.value) }) })),
              h(FieldRow, { label: t('relic.timing') }, h(SelectInput, { value: draft.timing, options: ['turn-start', 'combat-victory', 'pickup'], labels: TIMING_LABEL, onChange: (event) => set({ timing: event.target.value }) })),
              draft.effect === 'power' ? h(FieldRow, { label: t('relic.powerName') }, h(SelectInput, { value: draft.powerName || '', options: powerOptions, labels: Object.fromEntries(powerOptions.map((name) => [name, `${powerMeta(name).label} (${name})`])), onChange: (event) => set({ powerName: event.target.value }) })) : null,
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'wand', size: 15 }), t('semantic.title')),
              h('p', { className: 'ms2-hint' }, t('semantic.hint')),
              h('textarea', {
                className: 'ms2-input ms2-textarea ms2-descText', rows: 3, value: semanticText,
                placeholder: t('semantic.placeholder'),
                onChange: (event) => setSemanticText(event.target.value),
                onBlur: () => set({ semanticEffects: parseSemanticEffectText(semanticText) }),
              }),
              h('p', { className: 'ms2-hint' }, t('semantic.format')),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'eye', size: 15 }), t('card.hoverTips')),
              h('p', { className: 'ms2-hint' }, t('card.hoverTipsHint')),
              h('div', { className: 'ms2-keywordChips' },
                tipOptions.map(([value, label]) => {
                  const selected = (draft.hoverTips || []).includes(value)
                  return h('button', {
                    key: value, type: 'button', className: `ms2-chip${selected ? ' is-active' : ''}`,
                    onClick: () => set({ hoverTips: selected ? (draft.hoverTips || []).filter((entry) => entry !== value) : [...(draft.hoverTips || []), value] }),
                  }, selected ? '✓ ' : '', label)
                }),
                h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => onNewTip?.() }, h(Icon, { name: 'plus', size: 12 }), t('card.newTip')),
              ),
              h('p', { className: 'ms2-hint' }, t('card.tipHint')),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'code', size: 15 }), t('card.dynamicVars')),
              (draft.dynamicVars || []).length === 0 ? h('p', { className: 'ms2-hint' }, t('card.noVariables')) : null,
              (draft.dynamicVars || []).map((entry, index) => h('div', { key: index, className: 'ms2-varRow' },
                h('input', { className: 'ms2-input', list: 'ms2-relic-variable-options', value: entry.className || '', placeholder: t('card.varClass'), onChange: (event) => {
                  const found = variableOptions.find((option) => option.className === event.target.value)
                  setVariable(index, { className: event.target.value, ...(found ? { key: found.key } : {}) })
                } }),
                h('input', { className: 'ms2-input', value: entry.key || '', placeholder: t('card.varKey'), onChange: (event) => setVariable(index, { key: event.target.value }) }),
                h(NumberInput, { value: entry.value ?? 0, placeholder: t('card.varValue'), onChange: (event) => setVariable(index, { value: Number(event.target.value) }) }),
                h('button', { type: 'button', className: 'ms2-iconBtn danger', title: t('collection.delete'), onClick: () => set({ dynamicVars: draft.dynamicVars.filter((_, varIndex) => varIndex !== index) }) }, h(Icon, { name: 'trash', size: 14 })),
              )),
              h('datalist', { id: 'ms2-relic-variable-options' }, variableOptions.map((option) => h('option', { key: option.className, value: option.className }, option.label))),
              h('div', { className: 'ms2-actionsRow' },
                h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => set({ dynamicVars: [...(draft.dynamicVars || []), { className: '', key: '', value: 0 }] }) }, h(Icon, { name: 'plus', size: 13 }), t('card.addDynamicVar')),
                h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => onNewVariable?.() }, h(Icon, { name: 'wand', size: 13 }), t('card.newVariable')),
              ),
              h('p', { className: 'ms2-hint' }, t('card.varHint')),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'image', size: 15 }), t('relic.icon')),
              h(ImageInput, { label: t('relic.icon'), value: draft.icon || '', images, listId: 'ms2-relic-icon-images', onChange: (value) => set({ icon: value }) }),
              h(ImageInput, { label: t('relic.iconOutline'), value: draft.iconOutline || '', images, listId: 'ms2-relic-outline-images', onChange: (value) => set({ iconOutline: value }) }),
              h(ImageInput, { label: t('relic.bigIcon'), value: draft.bigIcon || '', images, listId: 'ms2-relic-big-images', onChange: (value) => set({ bigIcon: value }) }),
              h(ImagePreview, { path: draft.icon, emptyText: t('relic.icon') }),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'scroll', size: 15 }), t('field.description'), ' ', h('span', { className: draft.descriptionManual ? 'ms2-tag warn' : 'ms2-tag' }, draft.descriptionManual ? t('card.manual') : t('card.auto'))),
              h('textarea', { className: 'ms2-input ms2-textarea ms2-descText', rows: 4, value: description || '', onChange: (event) => set({ description: event.target.value, descriptionManual: true }) }),
              h('div', { className: 'ms2-actionsRow' },
                h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => set({ description: generated, descriptionManual: false }) }, h(Icon, { name: 'wand', size: 13 }), t('relic.generateDescription')),
              ),
              h(FieldRow, { label: t('field.flavor') }, h(TextInput, { value: draft.flavor || '', onChange: (event) => set({ flavor: event.target.value }) })),
              h('p', { className: 'ms2-hint' }, t('relic.flavorHint')),
            ),
            h('details', { className: 'ms2-details' },
              h('summary', null, t('relic.fields')),
              h('p', { className: 'ms2-hint' }, t('relic.fieldsHint')),
              h('div', { className: 'ms2-kvs' },
                ['Rarity', 'PackedIconPath', 'PackedIconOutlinePath', 'BigIconPath', 'CanonicalVars', 'IsAllowedInShops', 'AfterPlayerTurnStart', 'AfterCombatVictory', 'AfterObtained', 'HasUponPickupEffect', 'Flavor'].map((field) => h('div', { key: field, className: 'ms2-kv' }, h('span', null, field), h('code', null, 'RelicModel'))),
              ),
            ),
            h('div', { className: 'ms2-actionsRow' },
              h(Check, { label: t('field.starter'), checked: draft.starter === true, onChange: (value) => set({ starter: value }) }),
              h(Check, { label: t('field.shop'), checked: draft.shop !== false, onChange: (value) => set({ shop: value }) }),
              h(Check, { label: t('field.enabled'), checked: draft.enabled !== false, onChange: (value) => set({ enabled: value }) }),
            ),
            !isValidClass(draft.className) ? h('p', { className: 'ms2-errorText' }, t('card.invalidClass')) : null,
            h('div', { className: 'ms2-formActions' },
              onCancel ? h('button', { type: 'button', className: 'ms2-btn', onClick: onCancel }, t('common.cancel')) : null,
              h('button', { type: 'button', className: 'ms2-btn accent', disabled: !isValidClass(draft.className), onClick: onSave }, h(Icon, { name: 'save', size: 14 }), editing ? t('common.save') : t('relic.saveToLibrary')),
            ),
          ),
        ),
        h('aside', { className: 'ms2-presetSide' },
          h(RelicPreview, { t, relic: { ...draft, description } }),
          h('div', { className: 'ms2-hint ms2-presetNote' }, t('relic.presetDesc')),
        ),
      )
    }

    function RelicsPage({ t, drafts, project, state, images, onChange, onVariablesChange, onTipsChange, onGenerate, onCreatePool, onDeletePool, busy, onGenerateFromDesign }) {
      onVariablesChange = onVariablesChange || (() => {})
      onTipsChange = onTipsChange || (() => {})
      const [mode, setMode] = useState('library')
      const [selected, setSelected] = useState(null)
      const [query, setQuery] = useState('')
      const [rarity, setRarity] = useState('all')
      const [poolKind, setPoolKind] = useState('all')
      const [poolName, setPoolName] = useState('all')
      const [presetDraft, setPresetDraft] = useState(null)
      const [editing, setEditing] = useState(false)
      const [variableEditor, setVariableEditor] = useState(null)
      const [tipEditor, setTipEditor] = useState(null)
      const items = drafts.relics || []
      const projectRelics = project.relics || []
      const draftClasses = new Set(items.map((item) => item.className))
      const relics = useMemo(() => [
        ...items.map((item) => ({ ...newRelic(), ...item, image: item.image || item.icon || '', isDraft: true })),
        ...projectRelics.filter((entry) => !draftClasses.has(entry.className)).map((entry) => ({ ...entry, uid: `impl:${entry.className}`, isDraft: false })),
      ], [items, projectRelics])
      const relicPools = project.relicPools || []
      const poolKindByClass = useMemo(() => new Map(relicPools.map((pool) => [pool.className, pool.kind])), [relicPools])
      const poolKindFor = (relic) => poolKindByClass.get(relic.pool) || 'other'
      const relicPoolOptions = relicPools.map((pool) => pool.className)
      const relicPoolLabels = Object.fromEntries(relicPools.map((pool) => [pool.className, `${pool.className} · ${poolKindLabel(t, 'relic', pool.kind)}`]))
      const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase()
        return relics
          .filter((relic) => rarity === 'all' || relic.rarity === rarity)
          .filter((relic) => poolKind === 'all' || poolKindFor(relic) === poolKind)
          .filter((relic) => poolName === 'all' || relic.pool === poolName)
          .filter((relic) => !needle || `${relic.title} ${relic.className} ${relic.pool || ''} ${relic.description || ''} ${relic.descriptionPlain || ''}`.toLowerCase().includes(needle))
          .sort((left, right) => (RARITY_RANK[left.rarity] ?? 9) - (RARITY_RANK[right.rarity] ?? 9) || String(left.title).localeCompare(String(right.title), 'zh-CN'))
      }, [relics, query, rarity, poolKind, poolName, poolKindByClass])
      const current = relics.find((item) => item.uid === selected) || null
      useEffect(() => { if (selected && !relics.some((item) => item.uid === selected)) setSelected(null) }, [relics, selected])
      useEffect(() => { if (!selected && filtered.length > 0) setSelected(filtered[0].uid) }, [filtered, selected])
      const start = () => { setPresetDraft({ ...newRelic(), uid: uid(), className: uniqueClassName('NewRelic', [...items, ...projectRelics]) }); setEditing(false); setMode('preset') }
      const save = () => {
        if (!presetDraft) return
        const relic = { ...presetDraft }
        relic.description = relic.descriptionManual ? relic.description : generateRelicDescription(relic)
        const exists = items.some((item) => item.uid === relic.uid)
        onChange(exists ? items.map((item) => item.uid === relic.uid ? relic : item) : [...items, relic])
        setSelected(relic.uid); setMode('library'); setPresetDraft(null); setEditing(false)
      }
      const saveVariableEditor = () => {
        if (!variableEditor) return
        const value = variableEditor.value
        const currentVariables = drafts.variables || []
        const exists = currentVariables.some((entry) => entry.uid === value.uid)
        onVariablesChange(exists ? currentVariables.map((entry) => entry.uid === value.uid ? value : entry) : [...currentVariables, value])
        if (presetDraft) {
          setPresetDraft({ ...presetDraft, dynamicVars: [...(presetDraft.dynamicVars || []), { className: value.className, key: value.key, value: Number(value.value) || 0 }] })
        }
        setVariableEditor(null)
      }
      const saveTipEditor = () => {
        if (!tipEditor) return
        const value = tipEditor.value
        const currentTips = drafts.tips || []
        const exists = currentTips.some((entry) => entry.uid === value.uid)
        onTipsChange(exists ? currentTips.map((entry) => entry.uid === value.uid ? value : entry) : [...currentTips, value])
        if (presetDraft) {
          const ref = `custom:${value.key}`
          setPresetDraft({ ...presetDraft, hoverTips: [...new Set([...(presetDraft.hoverTips || []), ref])] })
        }
        setTipEditor(null)
      }
      const edit = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        setPresetDraft({ ...newRelic(), ...current }); setEditing(true); setMode('preset')
      }
      const remove = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        onChange(items.filter((item) => item.uid !== current.uid)); setSelected(null)
      }
      const duplicate = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        const copy = { ...newRelic(), ...current, uid: uid(), className: uniqueClassName(current.className, [...items, ...projectRelics]) }
        onChange([...items, copy]); setSelected(copy.uid)
      }
      const importRelic = () => {
        if (!current || !String(current.uid).startsWith('impl:')) return
        const copy = {
          ...newRelic(), ...current, uid: uid(), className: uniqueClassName(`${current.className}Draft`, [...items, ...projectRelics]),
          title: `${current.title} ${t('card.duplicateSuffix')}`,
          effect: current.effect || (Number(current.cards) > 0 ? 'draw' : 'none'),
          value: current.value || current.cards || 1,
          icon: current.image || '',
          descriptionManual: true,
        }
        onChange([...items, copy]); setSelected(copy.uid)
      }
      return h('div', { className: 'ms2-page' },
        h(PageHeader, {
          t, title: t('tab.relics'), hint: `${fill(t('relic.count'), { count: relics.length })} · ${fill(t('page.filtered'), { count: filtered.length })}`,
          actions: h('div', { className: 'ms2-actionsRow' },
            h(SubTabs, { t, value: mode, onChange: (value) => { if (value === 'preset' && !presetDraft) start(); else setMode(value) }, presetLabel: t('relic.newPreset') }),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: start }, h(Icon, { name: 'plus', size: 14 }), t('relic.newPreset')),
            h(DesignGenButton, { t, kind: 'relics', onGenerateFromDesign }),
          ),
        }),
        mode === 'pools'
          ? h(PoolsAndBatchPage, {
            t, kind: 'relics', items: drafts.relics || [], pools: project.relicPools || [],
            onChangeItems: onChange, onCreatePool, onDeletePool, busy, defaultPoolLabel: 'SharedRelicPool',
          })
          : mode === 'preset' && presetDraft
          ? h(RelicPresetForm, { t, draft: presetDraft, setDraft: setPresetDraft, project, images, variables: drafts.variables, tips: drafts.tips, onNewVariable: () => setVariableEditor({ value: newVariableDraft() }), onNewTip: () => setTipEditor({ value: newTipDraft(project.modId) }), onSave: save, onCancel: () => { setMode('library'); setPresetDraft(null) }, editing })
          : h(React.Fragment, null,
            h('div', { className: 'ms2-poolSummary' },
              RELIC_POOL_KINDS.slice(1).map((kind) => h('button', {
                key: kind, type: 'button', className: `ms2-poolChip${poolKind === kind ? ' is-active' : ''}`,
                onClick: () => setPoolKind(poolKind === kind ? 'all' : kind),
              }, `${poolKindLabel(t, 'relic', kind)} · ${relics.filter((relic) => poolKindFor(relic) === kind).length}`)),
            ),
            h('div', { className: 'ms2-toolbar' },
              h('div', { className: 'ms2-search' }, h(Icon, { name: 'search', size: 15 }), h('input', { className: 'ms2-input', placeholder: t('relic.search'), value: query, onChange: (event) => setQuery(event.target.value) })),
              h(SelectInput, { value: rarity, options: ['all', ...RELIC_RARITIES], labels: { all: t('relic.allRarities'), ...RARITY_LABEL }, onChange: (event) => setRarity(event.target.value) }),
              h(SelectInput, { value: poolKind, options: RELIC_POOL_KINDS, labels: Object.fromEntries(RELIC_POOL_KINDS.map((kind) => [kind, poolKindLabel(t, 'relic', kind)])), onChange: (event) => setPoolKind(event.target.value) }),
              relicPoolOptions.length > 0 ? h(SelectInput, { value: poolName, options: ['all', ...relicPoolOptions], labels: { all: t('relic.poolAll'), ...relicPoolLabels }, onChange: (event) => setPoolName(event.target.value) }) : null,
            ),
            h('div', { className: 'ms2-library' },
              h('div', { className: 'ms2-relicGrid' }, filtered.length === 0 ? h(Empty, { t }) : filtered.map((relic) => h('button', {
                key: relic.uid, type: 'button', className: `ms2-relicTile${relic.uid === selected ? ' is-selected' : ''}`, onClick: () => setSelected(relic.uid), 'data-rarity': relic.rarity || 'Common',
              },
                h('div', { className: 'ms2-relicIcon' }, powerIconImage(relic.image)),
                h('div', { className: 'ms2-relicBody' },
                  h('strong', { title: relic.title || relic.className }, relic.title || relic.className),
                  h('span', { className: 'ms2-cardMeta', title: `${rarityLabel(relic.rarity)} · ${EFFECT_LABEL[relic.effect] || relic.effect || ''}` }, `${rarityLabel(relic.rarity)} · ${EFFECT_LABEL[relic.effect] || relic.effect || ''}`),
                  h(StatusDot, { t, status: statusFor(state, 'relics', relic.className, Boolean(relic.uid && !String(relic.uid).startsWith('impl:'))) }),
                ),
              ))),
              h('div', { className: 'ms2-detailPane' },
                current ? h('div', { className: 'ms2-detail' },
                  h('div', { className: 'ms2-detailArt square' }, powerIconImage(current.image)),
                  h('div', { className: 'ms2-detailHead' }, h('h3', null, current.title || current.className), h('div', { className: 'ms2-pills' },
                    h('span', { className: 'ms2-pill' }, rarityLabel(current.rarity)),
                    h('span', { className: 'ms2-pill muted' }, EFFECT_LABEL[current.effect] || current.effect || '—'),
                    h(StatusDot, { t, status: statusFor(state, 'relics', current.className, Boolean(current.uid && !String(current.uid).startsWith('impl:'))) }),
                  )),
                  h('p', { className: 'ms2-desc' }, plainRelicText(current) ? h(RichText, { text: richRelicText(current) }) : '—'),
                  current.flavor ? h('p', { className: 'ms2-flavor' }, `“${current.flavor}”`) : null,
                  h('div', { className: 'ms2-kvs' },
                    current.pool ? h('div', { className: 'ms2-kv' }, h('span', null, t('relic.poolType')), h('code', null, current.pool)) : null,
                    current.image ? h('div', { className: 'ms2-kv' }, h('span', null, t('relic.icon')), h('code', null, current.image)) : null,
                    current.localizationKey ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.localization')), h('code', null, current.localizationKey)) : null,
                    current.file ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.sourceCode')), h('code', null, `${current.file}:${current.line}`)) : null,
                    current.timing ? h('div', { className: 'ms2-kv' }, h('span', null, t('relic.timing')), h('code', null, TIMING_LABEL[current.timing] || current.timing)) : null,
                  ),
                  h('div', { className: 'ms2-detailActions' },
                    current.isDraft ? h('button', { type: 'button', className: 'ms2-btn accent', onClick: edit }, h(Icon, { name: 'edit', size: 14 }), t('relic.editPreset')) : null,
                    current.isDraft ? h(GenerateButton, { t, kind: 'relics', preset: current, onGenerate }) : null,
                    current.isDraft ? h('button', { type: 'button', className: 'ms2-btn', onClick: duplicate }, h(Icon, { name: 'copy', size: 14 }), t('collection.duplicate')) : null,
                    current.isDraft ? h('button', { type: 'button', className: 'ms2-btn danger', onClick: remove }, h(Icon, { name: 'trash', size: 14 }), t('collection.delete')) : null,
                    !current.isDraft ? h('button', { type: 'button', className: 'ms2-btn accent', onClick: importRelic }, h(Icon, { name: 'plus', size: 14 }), t('relic.createDraft')) : null,
                  ),
                ) : h(Empty, { t }, t('common.select')),
              ),
            ),
          ),
        variableEditor ? h(Modal, { title: t('card.newVariable'), onClose: () => setVariableEditor(null), wide: true },
          h('div', { className: 'ms2-fields' },
            h(FieldRow, { label: t('card.varClass') }, h(TextInput, { value: variableEditor.value.className || '', onChange: (event) => setVariableEditor({ ...variableEditor, value: { ...variableEditor.value, className: event.target.value } }) })),
            h(FieldRow, { label: t('card.varKey') }, h(TextInput, { value: variableEditor.value.key || '', onChange: (event) => setVariableEditor({ ...variableEditor, value: { ...variableEditor.value, key: event.target.value } }) })),
            h(FieldRow, { label: t('card.keywordLabel') }, h(TextInput, { value: variableEditor.value.label || '', onChange: (event) => setVariableEditor({ ...variableEditor, value: { ...variableEditor.value, label: event.target.value } }) })),
            h(FieldRow, { label: t('card.varValue') }, h(NumberInput, { value: variableEditor.value.value ?? 0, onChange: (event) => setVariableEditor({ ...variableEditor, value: { ...variableEditor.value, value: Number(event.target.value) } }) })),
            h(FieldRow, { label: t('card.varDescription'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 4, value: variableEditor.value.description || '', onChange: (event) => setVariableEditor({ ...variableEditor, value: { ...variableEditor.value, description: event.target.value } }) })),
          ),
          h('div', { className: 'ms2-modalActions' },
            h('button', { type: 'button', className: 'ms2-btn', onClick: () => setVariableEditor(null) }, t('common.cancel')),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: saveVariableEditor }, h(Icon, { name: 'save', size: 14 }), t('common.save')),
          ),
        ) : null,
        tipEditor ? h(Modal, { title: t('card.newTip'), onClose: () => setTipEditor(null), wide: true },
          h('div', { className: 'ms2-fields' },
            h(FieldRow, { label: t('card.tipKey') }, h(TextInput, { value: tipEditor.value.key || '', onChange: (event) => setTipEditor({ ...tipEditor, value: { ...tipEditor.value, key: event.target.value } }) })),
            h(FieldRow, { label: t('card.tipLabel') }, h(TextInput, { value: tipEditor.value.label || '', onChange: (event) => setTipEditor({ ...tipEditor, value: { ...tipEditor.value, label: event.target.value } }) })),
            h(FieldRow, { label: t('card.tipDescription'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 4, value: tipEditor.value.description || '', onChange: (event) => setTipEditor({ ...tipEditor, value: { ...tipEditor.value, description: event.target.value } }) })),
            h('p', { className: 'ms2-hint ms2-full' }, t('card.tipHint')),
          ),
          h('div', { className: 'ms2-modalActions' },
            h('button', { type: 'button', className: 'ms2-btn', onClick: () => setTipEditor(null) }, t('common.cancel')),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: saveTipEditor }, h(Icon, { name: 'save', size: 14 }), t('common.save')),
          ),
        ) : null,
      )
    }

    /* ------------------------------------------------------------------ */
    /* Simple libraries: potions / events / enchantments                  */
    /* ------------------------------------------------------------------ */

    function PotionPresetForm({ t, draft, setDraft, project, images, onSave, onCancel, editing }) {
      const set = (patch) => setDraft({ ...draft, ...patch })
      const generated = generatePotionDescription(draft)
      const description = draft.descriptionManual === true ? draft.description : (draft.description || generated)
      const [semanticText, setSemanticText] = useState(() => semanticEffectsToText(draft.semanticEffects))
      useEffect(() => { setSemanticText(semanticEffectsToText(draft.semanticEffects)) }, [draft.uid])
      return h('div', { className: 'ms2-presetGrid' },
        h('div', { className: 'ms2-presetMain' },
          h('div', { className: 'ms2-card ms2-form' },
            h('div', { className: 'ms2-cardTitle' }, h(Icon, { name: 'potion', size: 16 }), t('potion.presetTitle')),
            h('div', { className: 'ms2-fields' },
              h(FieldRow, { label: t('field.className') }, h(TextInput, { value: draft.className, onChange: (event) => set({ className: event.target.value }) })),
              h(FieldRow, { label: t('field.title') }, h(TextInput, { value: draft.title, onChange: (event) => set({ title: event.target.value }) })),
              h(FieldRow, { label: t('field.rarity') }, h(SelectInput, { value: draft.rarity, options: POTION_RARITIES, labels: RARITY_LABEL, onChange: (event) => set({ rarity: event.target.value }) })),
              h(FieldRow, { label: t('potion.usage') }, h(SelectInput, { value: draft.usage || 'CombatOnly', options: POTION_USAGES, onChange: (event) => set({ usage: event.target.value }) })),
              h(FieldRow, { label: t('potion.target') }, h(SelectInput, { value: draft.target || 'Self', options: POTION_TARGETS, onChange: (event) => set({ target: event.target.value }) })),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'code', size: 15 }), t('card.dynamicVars')),
              h('div', { className: 'ms2-fields ms2-inlineFields' },
                h(FieldRow, { label: t('potion.cards') }, h(NumberInput, { value: draft.cards ?? 0, onChange: (event) => set({ cards: Number(event.target.value) }) })),
                h(FieldRow, { label: t('potion.energy') }, h(NumberInput, { value: draft.energy ?? 0, onChange: (event) => set({ energy: Number(event.target.value) }) })),
                h(FieldRow, { label: t('potion.heal') }, h(NumberInput, { value: draft.heal ?? 0, onChange: (event) => set({ heal: Number(event.target.value) }) })),
              ),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'wand', size: 15 }), t('semantic.title')),
              h('p', { className: 'ms2-hint' }, t('semantic.hint')),
              h('textarea', {
                className: 'ms2-input ms2-textarea ms2-descText', rows: 3, value: semanticText,
                placeholder: t('semantic.placeholder'),
                onChange: (event) => setSemanticText(event.target.value),
                onBlur: () => set({ semanticEffects: parseSemanticEffectText(semanticText) }),
              }),
              h('p', { className: 'ms2-hint' }, t('semantic.format')),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'image', size: 15 }), t('potion.icon')),
              h(ImageInput, { label: t('potion.icon'), value: draft.icon || '', images, listId: 'ms2-potion-images', onChange: (value) => set({ icon: value }) }),
              h(ImageInput, { label: t('potion.outline'), value: draft.outline || '', images, listId: 'ms2-potion-outlines', onChange: (value) => set({ outline: value }) }),
              h(ImagePreview, { path: draft.icon, emptyText: t('potion.icon') }),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'scroll', size: 15 }), t('field.description'), ' ', h('span', { className: draft.descriptionManual === true ? 'ms2-tag warn' : 'ms2-tag' }, draft.descriptionManual === true ? t('card.manual') : t('card.auto'))),
              h('textarea', { className: 'ms2-input ms2-textarea ms2-descText', rows: 4, value: description || '', onChange: (event) => set({ description: event.target.value, descriptionManual: true }) }),
              h('div', { className: 'ms2-actionsRow' },
                h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => set({ description: generated, descriptionManual: false }) }, h(Icon, { name: 'wand', size: 13 }), t('card.generateDescription')),
              ),
              h('p', { className: 'ms2-hint' }, `${project.modId || 'Mod'}/localization/zhs/potions.json`),
            ),
            h(Check, { label: t('field.enabled'), checked: draft.enabled !== false, onChange: (value) => set({ enabled: value }) }),
            !isValidClass(draft.className) ? h('p', { className: 'ms2-errorText' }, t('card.invalidClass')) : null,
            h('div', { className: 'ms2-formActions' },
              onCancel ? h('button', { type: 'button', className: 'ms2-btn', onClick: onCancel }, t('common.cancel')) : null,
              h('button', { type: 'button', className: 'ms2-btn accent', disabled: !isValidClass(draft.className), onClick: onSave }, h(Icon, { name: 'save', size: 14 }), editing ? t('common.save') : t('potion.saveToLibrary')),
            ),
          ),
        ),
        h('aside', { className: 'ms2-presetSide' },
          h('div', { className: 'ms2-liveCard' },
            h('div', { className: 'ms2-liveArt square' }, powerIconImage(draft.icon)),
            h('div', { className: 'ms2-liveBody' },
              h('strong', null, draft.title || draft.className),
              h('span', { className: 'ms2-cardMeta' }, `${rarityLabel(draft.rarity)} · ${draft.usage || 'CombatOnly'}`),
              h('p', { className: 'ms2-liveText' }, description ? h(RichText, { text: resolveDraftText(description, draft, false, true) }) : '—'),
            ),
          ),
          h('div', { className: 'ms2-hint ms2-presetNote' }, t('potion.presetDesc')),
        ),
      )
    }

    function PotionsPage({ t, drafts, project, state, images, onChange, onGenerate, onCreatePool, onDeletePool, busy, onGenerateFromDesign }) {
      const [mode, setMode] = useState('library')
      const [selected, setSelected] = useState(null)
      const [query, setQuery] = useState('')
      const [rarity, setRarity] = useState('all')
      const [presetDraft, setPresetDraft] = useState(null)
      const [editing, setEditing] = useState(false)
      const items = drafts.potions || []
      const projectList = project.potions || []
      const draftClasses = new Set(items.map((item) => item.className))
      const potions = useMemo(() => [
        ...items.map((item) => ({ ...newSimple('potions'), ...item, isDraft: true })),
        ...projectList.filter((entry) => !draftClasses.has(entry.className)).map((entry) => ({ ...entry, uid: `impl:${entry.className}`, isDraft: false })),
      ], [items, projectList])
      const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase()
        return potions
          .filter((potion) => rarity === 'all' || potion.rarity === rarity)
          .filter((potion) => !needle || `${potion.title} ${potion.className} ${potion.description || ''}`.toLowerCase().includes(needle))
          .sort((left, right) => (RARITY_RANK[left.rarity] ?? 9) - (RARITY_RANK[right.rarity] ?? 9) || String(left.title).localeCompare(String(right.title), 'zh-CN'))
      }, [potions, query, rarity])
      const current = potions.find((item) => item.uid === selected) || null
      useEffect(() => { if (selected && !potions.some((item) => item.uid === selected)) setSelected(null) }, [potions, selected])
      useEffect(() => { if (!selected && filtered.length > 0) setSelected(filtered[0].uid) }, [filtered, selected])
      const start = () => { setPresetDraft({ ...newSimple('potions'), uid: uid(), className: uniqueClassName('NewPotion', [...items, ...projectList]) }); setEditing(false); setMode('preset') }
      const save = () => {
        if (!presetDraft) return
        const potion = { ...presetDraft }
        potion.description = potion.descriptionManual === true
          ? potion.description
          : (generatePotionDescription(potion) || potion.description)
        const exists = items.some((item) => item.uid === potion.uid)
        onChange(exists ? items.map((item) => item.uid === potion.uid ? potion : item) : [...items, potion])
        setSelected(potion.uid); setMode('library'); setPresetDraft(null); setEditing(false)
      }
      const edit = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        setPresetDraft({ ...newSimple('potions'), ...current }); setEditing(true); setMode('preset')
      }
      const remove = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        onChange(items.filter((item) => item.uid !== current.uid)); setSelected(null)
      }
      const duplicate = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        const copy = { ...newSimple('potions'), ...current, uid: uid(), className: uniqueClassName(current.className, [...items, ...projectList]) }
        onChange([...items, copy]); setSelected(copy.uid)
      }
      const importPotion = () => {
        if (!current || !String(current.uid).startsWith('impl:')) return
        const copy = { ...newSimple('potions'), ...current, uid: uid(), className: uniqueClassName(`${current.className}Draft`, [...items, ...projectList]), title: `${current.title} ${t('card.duplicateSuffix')}`, icon: current.image || current.icon || '', descriptionManual: true }
        onChange([...items, copy]); setSelected(copy.uid)
      }
      return h('div', { className: 'ms2-page' },
        h(PageHeader, {
          t, title: t('tab.potions'), hint: `${fill(t('potion.count'), { count: potions.length })} · ${fill(t('page.filtered'), { count: filtered.length })}`,
          actions: h('div', { className: 'ms2-actionsRow' },
            h(SubTabs, { t, value: mode, onChange: (value) => { if (value === 'preset' && !presetDraft) start(); else setMode(value) }, presetLabel: t('potion.newPreset') }),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: start }, h(Icon, { name: 'plus', size: 14 }), t('potion.newPreset')),
            h(DesignGenButton, { t, kind: 'potions', onGenerateFromDesign }),
          ),
        }),
        mode === 'pools'
          ? h(PoolsAndBatchPage, {
            t, kind: 'potions', items: drafts.potions || [], pools: project.potionPools || [],
            onChangeItems: onChange, onCreatePool, onDeletePool, busy, defaultPoolLabel: 'SharedPotionPool',
          })
          : mode === 'preset' && presetDraft
          ? h(PotionPresetForm, { t, draft: presetDraft, setDraft: setPresetDraft, project, images, onSave: save, onCancel: () => { setMode('library'); setPresetDraft(null) }, editing })
          : h(React.Fragment, null,
            h('div', { className: 'ms2-toolbar' },
              h('div', { className: 'ms2-search' }, h(Icon, { name: 'search', size: 15 }), h('input', { className: 'ms2-input', placeholder: t('potion.search'), value: query, onChange: (event) => setQuery(event.target.value) })),
              h(SelectInput, { value: rarity, options: ['all', ...POTION_RARITIES], labels: { all: t('potion.rarityAll'), ...RARITY_LABEL }, onChange: (event) => setRarity(event.target.value) }),
            ),
            h('div', { className: 'ms2-library' },
              h('div', { className: 'ms2-potionGrid' }, filtered.length === 0 ? h(Empty, { t }) : filtered.map((potion) => h('button', {
                key: potion.uid, type: 'button', className: `ms2-potionTile${potion.uid === selected ? ' is-selected' : ''}`, onClick: () => setSelected(potion.uid), 'data-rarity': potion.rarity || 'Common',
              },
                h('div', { className: 'ms2-potionIcon' }, powerIconImage(potion.image || potion.icon)),
                h('div', { className: 'ms2-potionBody' },
                  h('strong', { title: potion.title }, potion.title || potion.className),
                  h('span', { className: 'ms2-cardMeta', title: `${rarityLabel(potion.rarity)} · ${potion.usage || 'CombatOnly'}` }, `${rarityLabel(potion.rarity)} · ${potion.usage || 'CombatOnly'}`),
                  h(StatusDot, { t, status: statusFor(state, 'potions', potion.className, Boolean(potion.uid && !String(potion.uid).startsWith('impl:'))) }),
                ),
              ))),
              h('div', { className: 'ms2-detailPane' },
                current ? h('div', { className: 'ms2-detail' },
                  h('div', { className: 'ms2-detailArt square' }, powerIconImage(current.image || current.icon)),
                  h('div', { className: 'ms2-detailHead' }, h('h3', null, current.title || current.className), h('div', { className: 'ms2-pills' },
                    h('span', { className: 'ms2-pill rarity' }, rarityLabel(current.rarity)),
                    h('span', { className: 'ms2-pill muted' }, current.usage || current.target || '—'),
                    h(StatusDot, { t, status: statusFor(state, 'potions', current.className, Boolean(current.uid && !String(current.uid).startsWith('impl:'))) }),
                  )),
                  h('p', { className: 'ms2-desc' }, current.descriptionRich ? h(RichText, { text: current.descriptionRich }) : (current.description ? h(RichText, { text: resolveDraftText(current.description, current, false, true) }) : '—')),
                  h('div', { className: 'ms2-detailStats' },
                    Number(current.cards) > 0 ? h('span', { className: 'ms2-statPill tone-draw' }, h(Icon, { name: 'cards', size: 13 }), String(current.cards)) : null,
                    Number(current.energy) > 0 ? h('span', { className: 'ms2-statPill tone-energy' }, h(Icon, { name: 'power', size: 13 }), String(current.energy)) : null,
                    Number(current.heal) > 0 ? h('span', { className: 'ms2-statPill tone-block' }, h(Icon, { name: 'heart', size: 13 }), String(current.heal)) : null,
                  ),
                  h('div', { className: 'ms2-kvs' },
                    current.image ? h('div', { className: 'ms2-kv' }, h('span', null, t('potion.icon')), h('code', { title: current.image }, current.image)) : null,
                    current.localizationKey ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.localization')), h('code', { title: current.localizationKey }, current.localizationKey)) : null,
                    current.file ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.sourceCode')), h('code', null, `${current.file}:${current.line}`)) : null,
                  ),
                  h('div', { className: 'ms2-detailActions' },
                    current.isDraft ? h('button', { type: 'button', className: 'ms2-btn accent', onClick: edit }, h(Icon, { name: 'edit', size: 14 }), t('potion.editPreset')) : null,
                    current.isDraft ? h(GenerateButton, { t, kind: 'potions', preset: current, onGenerate }) : null,
                    current.isDraft ? h('button', { type: 'button', className: 'ms2-btn', onClick: duplicate }, h(Icon, { name: 'copy', size: 14 }), t('collection.duplicate')) : null,
                    current.isDraft ? h('button', { type: 'button', className: 'ms2-btn danger', onClick: remove }, h(Icon, { name: 'trash', size: 14 }), t('collection.delete')) : null,
                    !current.isDraft ? h('button', { type: 'button', className: 'ms2-btn accent', onClick: importPotion }, h(Icon, { name: 'plus', size: 14 }), t('potion.createDraft')) : null,
                  ),
                ) : h(Empty, { t }, t('common.select')),
              ),
            ),
          ),
      )
    }

    function EnchantmentPresetForm({ t, draft, setDraft, project, images, onSave, onCancel, editing }) {
      const set = (patch) => setDraft({ ...draft, ...patch })
      return h('div', { className: 'ms2-presetGrid' },
        h('div', { className: 'ms2-presetMain' },
          h('div', { className: 'ms2-card ms2-form' },
            h('div', { className: 'ms2-cardTitle' }, h(Icon, { name: 'enchant', size: 16 }), t('enchant.presetTitle')),
            h('div', { className: 'ms2-fields' },
              h(FieldRow, { label: t('field.className') }, h(TextInput, { value: draft.className, onChange: (event) => set({ className: event.target.value }) })),
              h(FieldRow, { label: t('field.title') }, h(TextInput, { value: draft.title, onChange: (event) => set({ title: event.target.value }) })),
            ),
            h(Check, { label: t('enchant.showAmount'), checked: draft.showAmount !== false, onChange: (value) => set({ showAmount: value }) }),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'image', size: 15 }), t('enchant.icon')),
              h(ImageInput, { label: t('enchant.icon'), value: draft.icon || '', images, listId: 'ms2-enchant-images', onChange: (value) => set({ icon: value }) }),
              h(ImagePreview, { path: draft.icon, emptyText: t('enchant.icon') }),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'scroll', size: 15 }), t('field.description')),
              h('textarea', { className: 'ms2-input ms2-textarea ms2-descText', rows: 4, value: draft.description || '', onChange: (event) => set({ description: event.target.value }) }),
              h(FieldRow, { label: t('enchant.extraCardText'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 3, value: draft.extraText || '', onChange: (event) => set({ extraText: event.target.value }) })),
              h('p', { className: 'ms2-hint' }, `${project.modId || 'Mod'}/localization/zhs/enchantments.json`),
            ),
            h(Check, { label: t('field.enabled'), checked: draft.enabled !== false, onChange: (value) => set({ enabled: value }) }),
            !isValidClass(draft.className) ? h('p', { className: 'ms2-errorText' }, t('card.invalidClass')) : null,
            h('div', { className: 'ms2-formActions' },
              onCancel ? h('button', { type: 'button', className: 'ms2-btn', onClick: onCancel }, t('common.cancel')) : null,
              h('button', { type: 'button', className: 'ms2-btn accent', disabled: !isValidClass(draft.className), onClick: onSave }, h(Icon, { name: 'save', size: 14 }), editing ? t('common.save') : t('enchant.saveToLibrary')),
            ),
          ),
        ),
        h('aside', { className: 'ms2-presetSide' },
          h('div', { className: 'ms2-liveCard' },
            h('div', { className: 'ms2-liveArt square' }, powerIconImage(draft.icon)),
            h('div', { className: 'ms2-liveBody' },
              h('strong', null, draft.title || draft.className),
              h('span', { className: 'ms2-cardMeta' }, draft.showAmount !== false ? t('enchant.showAmount') : ''),
              h('p', { className: 'ms2-liveText' }, draft.description ? h(RichText, { text: resolveDraftText(draft.description, draft, false, true) }) : '—'),
              draft.extraText ? h('p', { className: 'ms2-liveText ms2-extraText' }, h(RichText, { text: resolveDraftText(draft.extraText, draft, false, true) })) : null,
            ),
          ),
          h('div', { className: 'ms2-hint ms2-presetNote' }, t('enchant.presetDesc')),
        ),
      )
    }

    function EnchantmentsPage({ onGenerateFromDesign,  t, drafts, project, state, images, onChange, onGenerate }) {
      const [mode, setMode] = useState('library')
      const [selected, setSelected] = useState(null)
      const [query, setQuery] = useState('')
      const [presetDraft, setPresetDraft] = useState(null)
      const [editing, setEditing] = useState(false)
      const items = drafts.enchantments || []
      const projectList = project.enchantments || []
      const draftClasses = new Set(items.map((item) => item.className))
      const entries = useMemo(() => [
        ...items.map((item) => ({ ...newSimple('enchantments'), ...item, isDraft: true })),
        ...projectList.filter((entry) => !draftClasses.has(entry.className)).map((entry) => ({ ...entry, uid: `impl:${entry.className}`, isDraft: false })),
      ], [items, projectList])
      const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase()
        return entries.filter((entry) => !needle || `${entry.title} ${entry.className} ${entry.description || ''}`.toLowerCase().includes(needle))
          .sort((left, right) => String(left.title).localeCompare(String(right.title), 'zh-CN'))
      }, [entries, query])
      const current = entries.find((item) => item.uid === selected) || null
      useEffect(() => { if (selected && !entries.some((item) => item.uid === selected)) setSelected(null) }, [entries, selected])
      useEffect(() => { if (!selected && filtered.length > 0) setSelected(filtered[0].uid) }, [filtered, selected])
      const start = () => { setPresetDraft({ ...newSimple('enchantments'), uid: uid(), className: uniqueClassName('NewEnchantment', [...items, ...projectList]) }); setEditing(false); setMode('preset') }
      const save = () => {
        if (!presetDraft) return
        const exists = items.some((item) => item.uid === presetDraft.uid)
        onChange(exists ? items.map((item) => item.uid === presetDraft.uid ? presetDraft : item) : [...items, presetDraft])
        setSelected(presetDraft.uid); setMode('library'); setPresetDraft(null); setEditing(false)
      }
      const edit = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        setPresetDraft({ ...newSimple('enchantments'), ...current }); setEditing(true); setMode('preset')
      }
      const remove = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        onChange(items.filter((item) => item.uid !== current.uid)); setSelected(null)
      }
      const duplicate = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        const copy = { ...newSimple('enchantments'), ...current, uid: uid(), className: uniqueClassName(current.className, [...items, ...projectList]) }
        onChange([...items, copy]); setSelected(copy.uid)
      }
      const importEntry = () => {
        if (!current || !String(current.uid).startsWith('impl:')) return
        const copy = { ...newSimple('enchantments'), ...current, uid: uid(), className: uniqueClassName(`${current.className}Draft`, [...items, ...projectList]), title: `${current.title} ${t('card.duplicateSuffix')}` }
        onChange([...items, copy]); setSelected(copy.uid)
      }
      return h('div', { className: 'ms2-page' },
        h(PageHeader, {
          t, title: t('tab.enchantments'), hint: `${fill(t('enchant.count'), { count: entries.length })} · ${fill(t('page.filtered'), { count: filtered.length })}`,
          actions: h('div', { className: 'ms2-actionsRow' },
            h(SubTabs, { t, value: mode, onChange: (value) => { if (value === 'preset' && !presetDraft) start(); else setMode(value) }, presetLabel: t('enchant.newPreset') }),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: start }, h(Icon, { name: 'plus', size: 14 }), t('enchant.newPreset')),
            h(DesignGenButton, { t, kind: 'enchantments', onGenerateFromDesign }),
          ),
        }),
        mode === 'preset' && presetDraft
          ? h(EnchantmentPresetForm, { t, draft: presetDraft, setDraft: setPresetDraft, project, images, onSave: save, onCancel: () => { setMode('library'); setPresetDraft(null) }, editing })
          : h(React.Fragment, null,
            h('div', { className: 'ms2-toolbar' },
              h('div', { className: 'ms2-search' }, h(Icon, { name: 'search', size: 15 }), h('input', { className: 'ms2-input', placeholder: t('enchant.search'), value: query, onChange: (event) => setQuery(event.target.value) })),
            ),
            h('div', { className: 'ms2-library' },
              h('div', { className: 'ms2-enchantGrid' }, filtered.length === 0 ? h(Empty, { t }) : filtered.map((entry) => h('button', {
                key: entry.uid, type: 'button', className: `ms2-enchantTile${entry.uid === selected ? ' is-selected' : ''}`, onClick: () => setSelected(entry.uid),
              },
                h('div', { className: 'ms2-enchantIcon' }, powerIconImage(entry.image || entry.icon)),
                h('div', { className: 'ms2-enchantBody' },
                  h('strong', { title: entry.title }, entry.title || entry.className),
                  h('span', { className: 'ms2-cardMeta' }, entry.showAmount !== false ? t('enchant.showAmount') : t('common.none')),                  h(StatusDot, { t, status: statusFor(state, 'enchantments', entry.className, Boolean(entry.uid && !String(entry.uid).startsWith('impl:'))) }),
                ),
              ))),
              h('div', { className: 'ms2-detailPane' },
                current ? h('div', { className: 'ms2-detail' },
                  h('div', { className: 'ms2-detailArt square' }, powerIconImage(current.image || current.icon)),
                  h('div', { className: 'ms2-detailHead' }, h('h3', null, current.title || current.className), h('div', { className: 'ms2-pills' },
                    h('span', { className: 'ms2-pill' }, current.showAmount !== false ? t('enchant.showAmount') : t('common.none')),
                    h(StatusDot, { t, status: statusFor(state, 'enchantments', current.className, Boolean(current.uid && !String(current.uid).startsWith('impl:'))) }),
                  )),
                  h('p', { className: 'ms2-desc' }, current.descriptionRich ? h(RichText, { text: current.descriptionRich }) : (current.description ? h(RichText, { text: resolveDraftText(current.description, current, false, true) }) : '—')),
                  current.extraText ? h('div', { className: 'ms2-extraText' }, h('span', { className: 'ms2-label' }, t('enchant.extraCardText')), h('p', null, h(RichText, { text: current.extraTextRich || resolveDraftText(current.extraText, current, false, true) }))) : null,
                  h('div', { className: 'ms2-kvs' },
                    current.image ? h('div', { className: 'ms2-kv' }, h('span', null, t('enchant.icon')), h('code', { title: current.image }, current.image)) : null,
                    current.localizationKey ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.localization')), h('code', null, current.localizationKey)) : null,
                    current.file ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.sourceCode')), h('code', null, `${current.file}:${current.line}`)) : null,
                  ),
                  h('div', { className: 'ms2-detailActions' },
                    current.isDraft ? h('button', { type: 'button', className: 'ms2-btn accent', onClick: edit }, h(Icon, { name: 'edit', size: 14 }), t('enchant.editPreset')) : null,
                    current.isDraft ? h(GenerateButton, { t, kind: 'enchantments', preset: current, onGenerate }) : null,
                    current.isDraft ? h('button', { type: 'button', className: 'ms2-btn', onClick: duplicate }, h(Icon, { name: 'copy', size: 14 }), t('collection.duplicate')) : null,
                    current.isDraft ? h('button', { type: 'button', className: 'ms2-btn danger', onClick: remove }, h(Icon, { name: 'trash', size: 14 }), t('collection.delete')) : null,
                    !current.isDraft ? h('button', { type: 'button', className: 'ms2-btn accent', onClick: importEntry }, h(Icon, { name: 'plus', size: 14 }), t('enchant.createDraft')) : null,
                  ),
                ) : h(Empty, { t }, t('common.select')),
              ),
            ),
          ),
      )
    }

    const SIMPLE_CONFIG = {
      potions: {
        icon: 'potion', fields: ['className', 'title', 'rarity', 'target', 'description'],
        selects: { rarity: POTION_RARITIES, target: ['Self', 'AnyEnemy', 'AllEnemies', 'None'] },
        textareas: ['description'], labels: { target: 'field.target' },
      },
      events: {
        icon: 'event', fields: ['className', 'title', 'act', 'description'],
        selects: {}, textareas: ['description'], labels: {},
      },
      enchantments: {
        icon: 'enchant', fields: ['className', 'title', 'extraText', 'description'],
        selects: {}, textareas: ['description', 'extraText'], labels: { extraText: 'field.extraText' },
      },
    }

    function EventPresetForm({ t, draft, setDraft, images, onSave, onCancel, editing }) {
      const event = normalizeEventDraft(draft)
      const set = (patch) => setDraft({ ...event, ...patch })
      const setStage = (index, patch) => {
        const stages = event.stages.map((stage, stageIndex) => stageIndex === index ? { ...stage, ...patch } : stage)
        set({ stages })
      }
      const setOption = (stageIndex, optionIndex, patch) => {
        const stages = event.stages.map((stage, currentStage) => currentStage !== stageIndex ? stage : {
          ...stage,
          options: stage.options.map((option, currentOption) => currentOption === optionIndex ? { ...option, ...patch } : option),
        })
        set({ stages })
      }
      const addStage = () => {
        const terminalIndex = event.stages.findIndex((stage) => stage.terminal)
        const insertAt = terminalIndex >= 0 ? terminalIndex : event.stages.length
        let index = insertAt
        let id = `PAGE_${index + 1}`
        while (event.stages.some((stage) => stage.id === id)) {
          index += 1
          id = `PAGE_${index + 1}`
        }
        const stages = [...event.stages]
        stages.splice(insertAt, 0, { uid: uid(), id, title: `阶段 ${index + 1}`, description: '', backgroundImage: '', backgroundScene: '', terminal: false, options: [] })
        set({ stages })
      }
      const addOption = (stageIndex) => {
        const stage = event.stages[stageIndex]
        if (!stage || stage.terminal) return
        let id = `OPTION_${stage.options.length + 1}`
        while (stage.options.some((option) => option.id === id)) id += '_2'
        setStage(stageIndex, {
          options: [...stage.options, {
            uid: uid(), id, title: id, description: '', target: event.stages.find((entry) => entry.terminal)?.id || 'END',
          }],
        })
      }
      return h('div', { className: 'ms2-presetGrid' },
        h('div', { className: 'ms2-presetMain' },
          h('div', { className: 'ms2-card ms2-form' },
            h('div', { className: 'ms2-cardTitle' }, h(Icon, { name: 'event', size: 16 }), editing ? t('event.stages') : t('collection.add')),
            h('div', { className: 'ms2-fields' },
              h(FieldRow, { label: t('field.className') }, h(TextInput, { value: event.className || '', onChange: (change) => set({ className: change.target.value }) })),
              h(FieldRow, { label: t('field.title') }, h(TextInput, { value: event.title || '', onChange: (change) => set({ title: change.target.value }) })),
              h(FieldRow, { label: t('field.act') }, h(TextInput, { value: event.act || 'Glory', onChange: (change) => set({ act: change.target.value }) })),
              h(FieldRow, { label: t('event.backgroundMode') }, h(SelectInput, { value: event.backgroundMode, options: ['image', 'scene'], labels: { image: t('event.backgroundImage'), scene: t('event.backgroundScene') }, onChange: (change) => set({ backgroundMode: change.target.value }) })),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'image', size: 15 }), t('event.background')),
              event.backgroundMode === 'scene'
                ? h('div', { className: 'ms2-fields' },
                  h(FieldRow, { label: t('event.backgroundScene') }, h(TextInput, { value: event.backgroundScene || '', placeholder: 'res://.../event_bg.tscn', onChange: (change) => set({ backgroundScene: change.target.value }) })),
                  h(FieldRow, { label: t('event.layoutScene') }, h(TextInput, { value: event.layoutScene || '', placeholder: 'res://.../event_layout.tscn', onChange: (change) => set({ layoutScene: change.target.value }) })),
                )
                : h(ImageInput, { label: t('event.backgroundImage'), value: event.backgroundImage || '', images, listId: `ms2-event-bg-${event.uid}`, onChange: (value) => set({ backgroundImage: value }) }),
              h('p', { className: 'ms2-hint' }, t('event.backgroundHint')),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'book', size: 15 }), t('event.story')),
              h('textarea', { className: 'ms2-input ms2-textarea', rows: 4, value: event.description || '', onChange: (change) => set({ description: change.target.value }) }),
            ),
            h('div', { className: 'ms2-section' },
              h('div', { className: 'ms2-sectionTitle' }, h(Icon, { name: 'layers', size: 15 }), t('event.stages')),
              event.stages.map((stage, stageIndex) => h('div', { key: stage.uid, className: 'ms2-eventStage' },
                h('div', { className: 'ms2-eventStageHead' },
                  h('strong', null, stage.title || stage.id),
                  h('code', null, stage.id),
                  stage.terminal ? h('span', { className: 'ms2-pill muted' }, t('event.end')) : null,
                  stageIndex > 0 && !stage.terminal ? h('button', { type: 'button', className: 'ms2-iconBtn danger', title: t('collection.delete'), onClick: () => set({ stages: event.stages.filter((_, index) => index !== stageIndex) }) }, h(Icon, { name: 'trash', size: 13 })) : null,
                ),
                h('div', { className: 'ms2-fields' },
                  h(FieldRow, { label: t('event.pageId') }, h(TextInput, { value: stage.id, disabled: stageIndex === 0, onChange: (change) => setStage(stageIndex, { id: change.target.value }) })),
                  h(FieldRow, { label: t('event.stageTitle') }, h(TextInput, { value: stage.title || '', onChange: (change) => setStage(stageIndex, { title: change.target.value }) })),
                  h(FieldRow, { label: t('event.pageDescription'), full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 3, value: stage.description || '', onChange: (change) => setStage(stageIndex, { description: change.target.value }) })),
                  h(FieldRow, { label: t('event.stageBackground'), full: true }, h('div', { className: 'ms2-eventBackground' },
                    h(ImageInput, { label: t('event.backgroundImage'), value: stage.backgroundImage || '', images, listId: `ms2-event-stage-${stage.uid}`, onChange: (value) => setStage(stageIndex, { backgroundImage: value }) }),
                    h(TextInput, { value: stage.backgroundScene || '', placeholder: t('event.backgroundScene'), onChange: (change) => setStage(stageIndex, { backgroundScene: change.target.value }) }),
                  )),
                ),
                stage.terminal
                  ? h('p', { className: 'ms2-hint ms2-eventTerminalHint' }, t('event.endHint'))
                  : h('div', { className: 'ms2-eventOptions' },
                    stage.options.map((option, optionIndex) => h('div', { key: option.uid, className: 'ms2-eventOptionRow' },
                      h(FieldRow, { label: t('event.optionId') }, h(TextInput, { value: option.id, onChange: (change) => setOption(stageIndex, optionIndex, { id: change.target.value }) })),
                      h(FieldRow, { label: t('event.optionTitle') }, h(TextInput, { value: option.title || '', onChange: (change) => setOption(stageIndex, optionIndex, { title: change.target.value }) })),
                      h(FieldRow, { label: t('event.target') }, h(SelectInput, { value: option.target || 'END', options: event.stages.map((entry) => entry.id), labels: Object.fromEntries(event.stages.map((entry) => [entry.id, entry.terminal ? `${entry.id} · ${t('event.end')}` : entry.id])), onChange: (change) => setOption(stageIndex, optionIndex, { target: change.target.value }) })),
                      h(FieldRow, { label: t('event.optionDescription') }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 2, value: option.description || '', onChange: (change) => setOption(stageIndex, optionIndex, { description: change.target.value }) })),
                      h('button', { type: 'button', className: 'ms2-iconBtn danger', title: t('collection.delete'), onClick: () => setStage(stageIndex, { options: stage.options.filter((_, index) => index !== optionIndex) }) }, h(Icon, { name: 'trash', size: 13 })),
                    )),
                    h('button', { type: 'button', className: 'ms2-btn tiny', onClick: () => addOption(stageIndex) }, h(Icon, { name: 'plus', size: 12 }), t('event.addOption')),
                  ),
              )),
              h('button', { type: 'button', className: 'ms2-btn tiny', onClick: addStage }, h(Icon, { name: 'plus', size: 12 }), t('event.addStage')),
              h('p', { className: 'ms2-hint' }, t('event.targetHint')),
              h('p', { className: 'ms2-hint' }, t('event.localizationHint')),
            ),
            !isValidClass(event.className) ? h('p', { className: 'ms2-errorText' }, t('card.invalidClass')) : null,
            h('div', { className: 'ms2-formActions' },
              h('button', { type: 'button', className: 'ms2-btn', onClick: onCancel }, t('common.cancel')),
              h('button', { type: 'button', className: 'ms2-btn accent', disabled: !isValidClass(event.className), onClick: onSave }, h(Icon, { name: 'save', size: 14 }), editing ? t('common.save') : t('collection.add')),
            ),
          ),
        ),
        h('aside', { className: 'ms2-presetSide' },
          h('div', { className: 'ms2-liveCard event' },
            h('div', { className: 'ms2-liveBody' },
              h('strong', null, event.title || event.className),
              h('span', { className: 'ms2-cardMeta' }, `${event.act || 'Glory'} · ${event.stages.length} ${t('event.stages')}`),
              h('p', { className: 'ms2-liveText' }, cleanGameText(event.description) || '—'),
              h('div', { className: 'ms2-pills' }, event.stages.map((stage) => h('span', { key: stage.uid, className: 'ms2-pill muted' }, `${stage.id} · ${stage.options.length}`))),
            ),
          ),
        ),
      )
    }

    function EventDetail({ t, value }) {
      const event = normalizeEventDraft(value)
      return h('div', { className: 'ms2-detail' },
        h('div', { className: 'ms2-detailHead' }, h('h3', null, event.title || event.className), h('span', { className: 'ms2-pill' }, event.act || 'Glory')),
        h('p', { className: 'ms2-desc' }, cleanGameText(event.description) || '—'),
        event.backgroundImage ? h('div', { className: 'ms2-kv' }, h('span', null, t('event.backgroundImage')), h('code', null, event.backgroundImage)) : null,
        event.backgroundScene ? h('div', { className: 'ms2-kv' }, h('span', null, t('event.backgroundScene')), h('code', null, event.backgroundScene)) : null,
        h('div', { className: 'ms2-eventDetailStages' }, event.stages.map((stage) => h('div', { key: stage.uid, className: 'ms2-eventStage' },
          h('div', { className: 'ms2-eventStageHead' }, h('strong', null, stage.title || stage.id), h('code', null, stage.id), stage.terminal ? h('span', { className: 'ms2-pill muted' }, t('event.end')) : null),
          h('p', { className: 'ms2-hint' }, cleanGameText(stage.description) || t('common.none')),
          stage.terminal ? null : stage.options.map((option) => h('div', { key: option.uid, className: 'ms2-eventOptionRead' },
            h('strong', null, option.title || option.id),
            h('span', { className: 'ms2-pill muted' }, event.stages.find((entry) => entry.id === option.target)?.terminal ? t('event.end') : option.target),
            h('p', { className: 'ms2-hint' }, cleanGameText(option.description) || '—'),
          )),
        ))),
      )
    }

    function SimpleEditor({ t, kind, value, onChange }) {
      const config = SIMPLE_CONFIG[kind]
      if (!value) return h(Empty, { t }, t('common.select'))
      const update = (patch) => onChange({ ...value, ...patch })
      return h('div', { className: 'ms2-detail' },
        h('div', { className: 'ms2-detailHead' }, h('h3', null, value.title || value.className), h('div', { className: 'ms2-pills' },
          value.rarity ? h('span', { className: 'ms2-pill' }, rarityLabel(value.rarity)) : null,
          value.act ? h('span', { className: 'ms2-pill' }, value.act) : null,
        )),
        h('div', { className: 'ms2-fields' }, config.fields.map((field) => {
          const label = t(config.labels?.[field] || `field.${field}`)
          if (config.textareas.includes(field)) return h(FieldRow, { key: field, label, full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: field === 'description' ? 5 : 3, value: value[field] ?? '', onChange: (event) => update({ [field]: event.target.value }) }))
          if (config.selects[field]) return h(FieldRow, { key: field, label }, h(SelectInput, { value: value[field] ?? '', options: config.selects[field], onChange: (event) => update({ [field]: event.target.value }) }))
          return h(FieldRow, { key: field, label }, h(TextInput, { value: value[field] ?? '', onChange: (event) => update({ [field]: event.target.value }) }))
        })),
        h('div', { className: 'ms2-kvs' },
          value.localizationKey ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.localization')), h('code', null, value.localizationKey)) : null,
          value.file ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.sourceCode')), h('code', null, `${value.file}:${value.line}`)) : null,
        ),
      )
    }

    function SimpleLibraryPage({ onGenerateFromDesign,  t, kind, title, items, projectEntries, state, onChange, images, onGenerate }) {
      const [mode, setMode] = useState('library')
      const [selected, setSelected] = useState(null)
      const [query, setQuery] = useState('')
      const [presetDraft, setPresetDraft] = useState(null)
      const [editing, setEditing] = useState(false)
      const drafts = items || []
      const projectList = projectEntries || []
      const draftClasses = new Set(drafts.map((item) => item.className))
      const merged = useMemo(() => [
        ...drafts.map((item) => ({ ...newSimple(kind), ...item, isDraft: true })),
        ...projectList.filter((entry) => !draftClasses.has(entry.className)).map((entry) => ({ ...entry, uid: `impl:${entry.className}`, isDraft: false })),
      ], [drafts, projectList])
      const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase()
        return merged.filter((item) => !needle || `${item.title} ${item.className} ${item.description}`.toLowerCase().includes(needle))
      }, [merged, query])
      const current = merged.find((item) => item.uid === selected) || null
      useEffect(() => { if (selected && !merged.some((item) => item.uid === selected)) setSelected(null) }, [merged, selected])
      useEffect(() => { if (!selected && filtered.length > 0) setSelected(filtered[0].uid) }, [filtered, selected])
      const start = () => { setPresetDraft({ ...newSimple(kind), uid: uid(), className: uniqueClassName(newSimple(kind).className, [...drafts, ...projectList]) }); setEditing(false); setMode('preset') }
      const save = () => {
        if (!presetDraft) return
        const exists = drafts.some((item) => item.uid === presetDraft.uid)
        onChange(exists ? drafts.map((item) => item.uid === presetDraft.uid ? presetDraft : item) : [...drafts, presetDraft])
        setSelected(presetDraft.uid); setEditing(false); setMode('library'); setPresetDraft(null)
      }
      const edit = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        setPresetDraft({ ...newSimple(kind), ...current })
        setEditing(true)
        setMode('preset')
      }
      const updateCurrent = (patch) => {
        if (!current || String(current.uid).startsWith('impl:')) return
        onChange(drafts.map((item) => item.uid === current.uid ? { ...item, ...patch } : item))
      }
      const remove = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        onChange(drafts.filter((item) => item.uid !== current.uid)); setSelected(null)
      }
      const duplicate = () => {
        if (!current || String(current.uid).startsWith('impl:')) return
        const copy = { ...current, uid: uid(), className: uniqueClassName(current.className, [...drafts, ...projectList]) }
        onChange([...drafts, copy]); setSelected(copy.uid)
      }
      const importEntry = () => {
        if (!current || !String(current.uid).startsWith('impl:')) return
        const copy = { ...newSimple(kind), ...current, uid: uid(), className: uniqueClassName(`${current.className}Draft`, [...drafts, ...projectList]), title: `${current.title} ${t('card.duplicateSuffix')}` }
        onChange([...drafts, copy]); setSelected(copy.uid)
      }
      const config = SIMPLE_CONFIG[kind]
      return h('div', { className: 'ms2-page' },
        h(PageHeader, {
          t, title, hint: `${merged.length} · ${fill(t('page.filtered'), { count: filtered.length })} · ${t('page.count')}`,
          actions: h('div', { className: 'ms2-actionsRow' },
            h(SubTabs, { t, value: mode, onChange: (value) => { if (value === 'preset' && !presetDraft) start(); else setMode(value) }, presetLabel: t('collection.presets') }),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: start }, h(Icon, { name: 'plus', size: 14 }), t('collection.add')),
            h(DesignGenButton, { t, kind: 'events', onGenerateFromDesign }),
          ),
        }),
        mode === 'preset' && presetDraft && kind === 'events'
          ? h(EventPresetForm, {
            t, draft: presetDraft, setDraft: setPresetDraft, images,
            onSave: save, onCancel: () => { setMode('library'); setPresetDraft(null) }, editing: Boolean(editing),
          })
          : mode === 'preset' && presetDraft
          ? h('div', { className: 'ms2-presetGrid' },
            h('div', { className: 'ms2-presetMain' }, h('div', { className: 'ms2-card ms2-form' },
              h('div', { className: 'ms2-cardTitle' }, h(Icon, { name: config.icon, size: 16 }), t('page.preset')),
              h('div', { className: 'ms2-fields' }, SIMPLE_CONFIG[kind].fields.map((field) => {
                const label = t(SIMPLE_CONFIG[kind].labels?.[field] || `field.${field}`)
                if (SIMPLE_CONFIG[kind].textareas.includes(field)) return h(FieldRow, { key: field, label, full: true }, h('textarea', { className: 'ms2-input ms2-textarea', rows: 4, value: presetDraft[field] ?? '', onChange: (event) => setPresetDraft({ ...presetDraft, [field]: event.target.value }) }))
                if (SIMPLE_CONFIG[kind].selects[field]) return h(FieldRow, { key: field, label }, h(SelectInput, { value: presetDraft[field] ?? '', options: SIMPLE_CONFIG[kind].selects[field], onChange: (event) => setPresetDraft({ ...presetDraft, [field]: event.target.value }) }))
                return h(FieldRow, { key: field, label }, h(TextInput, { value: presetDraft[field] ?? '', onChange: (event) => setPresetDraft({ ...presetDraft, [field]: event.target.value }) }))
              })),
              !isValidClass(presetDraft.className) ? h('p', { className: 'ms2-errorText' }, t('card.invalidClass')) : null,
              h('div', { className: 'ms2-formActions' },
                h('button', { type: 'button', className: 'ms2-btn', onClick: () => { setMode('library'); setPresetDraft(null) } }, t('common.cancel')),
                h('button', { type: 'button', className: 'ms2-btn accent', disabled: !isValidClass(presetDraft.className), onClick: save }, h(Icon, { name: 'save', size: 14 }), t('collection.add')),
              ),
            )),
            h('aside', { className: 'ms2-presetSide' }, h('div', { className: 'ms2-liveCard' },
              h('div', { className: 'ms2-liveArt square' }, h(Icon, { name: config.icon, size: 32 })),
              h('div', { className: 'ms2-liveBody' },
                h('strong', null, presetDraft.title || presetDraft.className),
                h('span', { className: 'ms2-cardMeta' }, presetDraft.rarity || presetDraft.act || ''),
                h('p', { className: 'ms2-liveText' }, cleanGameText(presetDraft.description) || '—'),
              ),
            )),
          )
          : h(React.Fragment, null,
            h('div', { className: 'ms2-toolbar' }, h('div', { className: 'ms2-search' }, h(Icon, { name: 'search', size: 15 }), h('input', { className: 'ms2-input', placeholder: t('card.search'), value: query, onChange: (event) => setQuery(event.target.value) }))),
            h('div', { className: 'ms2-library' },
              h('div', { className: 'ms2-list' }, filtered.length === 0 ? h(Empty, { t }) : filtered.map((item) => h('button', {
                key: item.uid, type: 'button', className: `ms2-row${item.uid === selected ? ' is-selected' : ''}`, onClick: () => setSelected(item.uid),
              },
                h('span', { className: 'ms2-rowIcon' }, h(Icon, { name: config.icon, size: 16 })),
                h('span', { className: 'ms2-rowMain' },
                  h('span', { className: 'ms2-rowTitle', title: item.title || item.className }, item.title || item.className),
                  h('span', { className: 'ms2-rowSub', title: item.className }, item.className),
                ),
                h(StatusDot, { t, status: statusFor(state, kind, item.className, Boolean(item.uid && !String(item.uid).startsWith('impl:'))) }),
              ))),
              h('div', { className: 'ms2-detailPane' },
                current && !current.isDraft
                  ? h('div', { className: 'ms2-detail' },
                    kind === 'events'
                      ? h(EventDetail, { t, value: current })
                      : h(React.Fragment, null,
                        h('div', { className: 'ms2-detailHead' }, h('h3', null, current.title || current.className), h(StatusDot, { t, status: statusFor(state, kind, current.className, false) })),
                        h('p', { className: 'ms2-desc' }, cleanGameText(current.description) || '—'),
                      ),
                    h('div', { className: 'ms2-kvs' },
                      current.file ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.sourceCode')), h('code', null, `${current.file}:${current.line}`)) : null,
                      current.localizationKey ? h('div', { className: 'ms2-kv' }, h('span', null, t('card.localization')), h('code', null, current.localizationKey)) : null,
                    ),
                    h('div', { className: 'ms2-detailActions' }, h('button', { type: 'button', className: 'ms2-btn accent', onClick: importEntry }, h(Icon, { name: 'plus', size: 14 }), t('collection.add'))),
                  )
                  : kind === 'events' && current
                    ? h('div', null,
                      h(EventDetail, { t, value: current }),
                      h('div', { className: 'ms2-detailActions' },
                        h('button', { type: 'button', className: 'ms2-btn accent', onClick: edit }, h(Icon, { name: 'edit', size: 14 }), t('common.save')),
                        h(GenerateButton, { t, kind, preset: current, onGenerate }),
                        h('button', { type: 'button', className: 'ms2-btn', onClick: duplicate }, h(Icon, { name: 'copy', size: 14 }), t('collection.duplicate')),
                        h('button', { type: 'button', className: 'ms2-btn danger', onClick: remove }, h(Icon, { name: 'trash', size: 14 }), t('collection.delete')),
                      ),
                    )
                    : h('div', null,
                      h(SimpleEditor, { t, kind, value: current, onChange: updateCurrent }),
                      current ? h('div', { className: 'ms2-detailActions' },
                        h(GenerateButton, { t, kind, preset: current, onGenerate }),
                        h('button', { type: 'button', className: 'ms2-btn', onClick: duplicate }, h(Icon, { name: 'copy', size: 14 }), t('collection.duplicate')),
                        h('button', { type: 'button', className: 'ms2-btn danger', onClick: remove }, h(Icon, { name: 'trash', size: 14 }), t('collection.delete')),
                      ) : null,
                    ),
              ),
            ),
          ),
      )
    }

    /* ------------------------------------------------------------------ */
    /* Code map                                                           */
    /* ------------------------------------------------------------------ */

    function CodePage({ t, scan }) {
      const items = scan?.items ?? []
      const [query, setQuery] = useState('')
      const [kind, setKind] = useState('all')
      const [selected, setSelected] = useState(null)
      const [onlyKey, setOnlyKey] = useState(true)
      const keyKinds = ['manager', 'singleton', 'eventManager']
      const kinds = ['all', ...CODE_KINDS]
      const kindLabels = { all: t('code.all'), ...Object.fromEntries(CODE_KINDS.map((entry) => [entry, codeKindLabel(t, entry)])) }
      const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase()
        return items.filter((item) => {
          if (onlyKey && kind === 'all' && !keyKinds.includes(item.kind)) return false
          if (kind !== 'all' && item.kind !== kind) return false
          if (!needle) return true
          return `${item.className} ${item.namespace} ${item.base} ${item.file}`.toLowerCase().includes(needle)
        }).slice(0, 500)
      }, [items, query, kind, onlyKey])
      const current = filtered.find((item) => item.className === selected) || items.find((item) => item.className === selected) || null
      return h('div', { className: 'ms2-page' },
        h(PageHeader, {
          t, title: t('tab.code'), hint: t('code.hint'),
          actions: h('div', { className: 'ms2-toolbar compact' },
            h(Check, { label: t('code.onlyKey'), checked: onlyKey, onChange: setOnlyKey }),
            h('div', { className: 'ms2-search' }, h(Icon, { name: 'search', size: 15 }), h('input', { className: 'ms2-input', placeholder: t('code.search'), value: query, onChange: (event) => setQuery(event.target.value) })),
            h(SelectInput, { value: kind, options: kinds, labels: kindLabels, onChange: (event) => setKind(event.target.value) }),
          ),
        }),
        h('div', { className: 'ms2-codeSplit' },
          h('div', { className: 'ms2-list' },
            filtered.length === 0 ? h(Empty, { t }, t('code.empty')) : filtered.map((item) => h('button', {
              key: `${item.file}:${item.line}:${item.className}`,
              type: 'button',
              className: `ms2-codeRow${current && current.className === item.className && current.file === item.file ? ' is-selected' : ''}`,
              onClick: () => setSelected(item.className),
            },
              h('span', { className: 'ms2-codeName', title: item.className }, item.className),
              h('span', { className: `ms2-kindBadge kind-${item.kind}` }, codeKindLabel(t, item.kind)),
              h('span', { className: 'ms2-codeFile', title: `${item.file}:${item.line}` }, `${item.file}:${item.line}`),
            )),
          ),
          h('div', { className: 'ms2-editor' },
            current
              ? h('div', { className: 'ms2-card' },
                h('h3', null, current.className),
                h('div', { className: 'ms2-kv' }, h('span', null, 'kind'), h('code', null, codeKindLabel(t, current.kind))),
                h('div', { className: 'ms2-kv' }, h('span', null, 'namespace'), h('code', null, current.namespace || '—')),
                h('div', { className: 'ms2-kv' }, h('span', null, 'base'), h('code', null, current.base || '—')),
                h('div', { className: 'ms2-kv' }, h('span', null, 'file'), h('code', null, `${current.file}:${current.line}`)),
                h('div', { className: 'ms2-kv' }, h('span', null, 'generated'), h('code', null, current.isGenerated ? 'yes' : 'no')),
                current.attributes.length ? h('pre', { className: 'ms2-pre' }, current.attributes.join('\n')) : null,
              )
              : h(Empty, { t }, t('common.select')),
          ),
        ),
      )
    }

    function ConsolePage({ t }) {
      const logs = useConsoleLogs()
      const [filter, setFilter] = useState('all')
      const filtered = useMemo(() => logs.filter((entry) => filter === 'all' || entry.level === filter), [logs, filter])
      return h('div', { className: 'ms2-page' },
        h(PageHeader, {
          t, title: t('tab.console'), hint: t('console.hint'),
          actions: h('div', { className: 'ms2-toolbar compact' },
            h(SelectInput, {
              value: filter,
              options: ['all', 'success', 'error'],
              labels: { all: t('console.all'), success: t('console.success'), error: t('console.error') },
              onChange: (event) => setFilter(event.target.value),
            }),
            h('button', { type: 'button', className: 'ms2-btn', onClick: clearConsoleLogs }, h(Icon, { name: 'trash', size: 14 }), t('console.clear')),
          ),
        }),
        h('div', { className: 'ms2-console' },
          h('div', { className: 'ms2-termBar' },
            h('span', { className: 'ms2-termDots' }, h('i', null), h('i', null), h('i', null)),
            h('span', { className: 'ms2-termTitle' }, `PS ${t('console.prompt')} >`),
            h('span', { className: 'ms2-termMeta' }, `${filtered.length}/${logs.length}`),
          ),
          filtered.length === 0
            ? h('div', { className: 'ms2-termLine muted' }, h('span', { className: 'ms2-termPrompt' }, '>'), t('console.empty'))
            : filtered.map((entry) => h('div', { key: entry.id, className: `ms2-termLine level-${entry.level}` },
              h('span', { className: 'ms2-termPrompt' }, entry.level === 'error' ? '!!' : '>'),
              h('span', { className: 'ms2-termTime' }, formatTime(entry.at)),
              h('span', { className: 'ms2-termLevel' }, entry.level === 'error' ? t('console.error') : t('console.success')),
              h('span', { className: 'ms2-termAction' }, consoleActionLabel(t, entry.action)),
              h('span', { className: 'ms2-termText' }, consoleSummary(t, entry)),
              consoleDetail(entry) ? h('pre', { className: 'ms2-termDetail' }, consoleDetail(entry)) : null,
            )),
          h('div', { className: 'ms2-termLine muted' }, h('span', { className: 'ms2-termPrompt' }, '>'), h('span', { className: 'ms2-termCaret' }, '█')),
        ),
      )
    }

    /* ------------------------------------------------------------------ */
    /* Knowledge                                                          */
    /* ------------------------------------------------------------------ */

    function KnowledgePage({ t }) {
      const topics = [
        { id: 'basics', label: t('knowledge.basics'), icon: 'book', group: t('knowledge.group.start') },
        { id: 'ritsulib', label: t('knowledge.ritsulib'), icon: 'book', group: t('knowledge.group.start') },
        { id: 'ritsulib-start', label: t('knowledge.ritsulib-start'), icon: 'code', group: t('knowledge.group.start') },
        { id: 'ritsulib-content', label: t('knowledge.ritsulib-content'), icon: 'cards', group: t('knowledge.group.content') },
        { id: 'ritsulib-systems', label: t('knowledge.ritsulib-systems'), icon: 'zap', group: t('knowledge.group.systems') },
        { id: 'ritsulib-tools', label: t('knowledge.ritsulib-tools'), icon: 'package', group: t('knowledge.group.tools') },
        { id: 'code-generation', label: t('knowledge.code-generation'), icon: 'code', group: t('knowledge.group.reference') },
        { id: 'card-text', label: t('knowledge.card-text'), icon: 'scroll', group: t('knowledge.group.reference') },
        { id: 'relic-text', label: t('knowledge.relic-text'), icon: 'relic', group: t('knowledge.group.reference') },
        { id: 'description-text', label: t('knowledge.description-text'), icon: 'wand', group: t('knowledge.group.reference') },
      ]
      const [topic, setTopic] = useState('basics')
      const [text, setText] = useState(null)
      const [error, setError] = useState(null)
      useEffect(() => {
        let cancelled = false
        setText(null); setError(null)
        api('knowledge', { topic }).then((result) => { if (!cancelled) setText(result.text) }).catch((err) => { if (!cancelled) setError(err.message) })
        return () => { cancelled = true }
      }, [topic])
      const groups = [...new Set(topics.map((entry) => entry.group))]
      const current = topics.find((entry) => entry.id === topic)
      return h('div', { className: 'ms2-page' },
        h(PageHeader, { t, title: t('tab.knowledge'), hint: current ? current.label : '' }),
        h('div', { className: 'ms2-knowledge' },
          h('aside', { className: 'ms2-knowledgeNav' },
            groups.map((group) => h('div', { key: group, className: 'ms2-knowledgeGroup' },
              h('span', { className: 'ms2-navGroupLabel' }, group),
              topics.filter((entry) => entry.group === group).map((entry) => h('button', {
                key: entry.id, type: 'button', className: `ms2-knowledgeItem${entry.id === topic ? ' is-active' : ''}`, onClick: () => setTopic(entry.id),
              }, h(Icon, { name: entry.icon, size: 15 }), entry.label)),
            )),
          ),
          h('div', { className: 'ms2-knowledgeBody' },
            text === null && !error ? h(Empty, { t }, t('knowledge.loading')) : null,
            error ? h(Empty, { t }, `${t('knowledge.error')} ${error}`) : null,
            text !== null ? h(Markdown, {
              text,
              onLink: (id) => { if (topics.some((entry) => entry.id === id)) setTopic(id) },
            }) : null,
          ),
        ),
      )
    }

    /* ------------------------------------------------------------------ */
    /* More                                                               */
    /* ------------------------------------------------------------------ */

    function MorePage({ t }) {
      const cards = [
        ['more.orbs', 'power'],
        ['more.ancients', 'relic'],
        ['more.monsters', 'sword'],
        ['more.timeline', 'event'],
        ['more.audio', 'wand'],
      ]
      return h('div', { className: 'ms2-page ms2-scroll' },
        h(PageHeader, { t, title: t('more.title'), hint: t('more.body') }),
        h('div', { className: 'ms2-moreGrid' },
          cards.map(([key, icon]) => h('div', { key, className: 'ms2-card ms2-moreCard' },
            h('span', { className: 'ms2-moreIcon' }, h(Icon, { name: icon, size: 22 })),
            h('strong', null, t(key)),
            h('span', { className: 'ms2-pill muted' }, t('more.planned')),
          )),
        ),
      )
    }

    /* ------------------------------------------------------------------ */
    /* Panel                                                              */
    /* ------------------------------------------------------------------ */

    const NAV_GROUPS = [
      { label: 'nav.workspace', items: [['source', 'folder'], ['overview', 'dashboard'], ['design', 'docs']] },
      { label: 'nav.content', items: [['character', 'user'], ['cards', 'cards'], ['tips', 'eye'], ['powers', 'power'], ['relics', 'relic'], ['potions', 'potion'], ['events', 'event'], ['enchantments', 'enchant']] },
      { label: 'nav.reference', items: [['code', 'code'], ['console', 'code'], ['knowledge', 'book']] },
      { label: 'nav.more', items: [['more', 'more']] },
    ]

    function ModStudioPanel(props) {
      const { t, pickDirectory } = props
      const [state, setState] = useState(null)
      const [drafts, setDrafts] = useState(emptyDrafts)
      const [tab, setTab] = useState('overview')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const [notice, setNotice] = useState(null)
      const [saveState, setSaveState] = useState('saved')
      const [dirty, setDirty] = useState(false)
      const [confirmSync, setConfirmSync] = useState(false)
      const [compiling, setCompiling] = useState(false)
      const [confirmRemove, setConfirmRemove] = useState(false)
      const [enumOpen, setEnumOpen] = useState(false)
      const [designGen, setDesignGen] = useState(null)
      const designGenRef = useRef(null)
      designGenRef.current = designGen
      const [newProjectOpen, setNewProjectOpen] = useState(false)
      const [manualOpen, setManualOpen] = useState(false)
      const [manual, setManual] = useState('')
      const [images, setImages] = useState([])
      const [source, setSource] = useState(null)
      const mounted = useRef(true)
      const latestDrafts = useRef(drafts)
      const revision = useRef(0)
      const projectEpoch = useRef(0)
      const projectRoot = useRef(null)
      const operation = useRef(false)
      const dirtyRef = useRef(false)
      const saveQueue = useRef(null)
      if (!saveQueue.current) saveQueue.current = createDraftSaveQueue(async (snapshot) => {
        await api('save-drafts', { drafts: snapshot.drafts, projectRoot: snapshot.root })
        if (mounted.current && projectEpoch.current === snapshot.epoch && revision.current === snapshot.revision) {
          dirtyRef.current = false
          setDirty(false); setSaveState('saved')
        }
      })
      const flushDrafts = () => {
        if (!dirtyRef.current || !projectRoot.current) return Promise.resolve()
        return saveQueue.current({ drafts: latestDrafts.current, root: projectRoot.current, epoch: projectEpoch.current, revision: revision.current })
      }
      const acceptProject = (result, loaded, recovered = false) => {
        projectEpoch.current += 1
        projectRoot.current = result.project?.root || null
        revision.current += 1
        latestDrafts.current = loaded
        dirtyRef.current = recovered
        setDirty(recovered); setSaveState(recovered ? 'saving' : 'saved')
        setState(result); setDrafts(loaded); setActiveMedia(result.project)
      }

      // Every preset carries a Generate action. It saves pending edits first so
      // the generated code always matches what the user sees.
      const generatePreset = async (kind, preset) => {
        if (!preset) return { written: 0, updated: 0 }
        if (kind === 'character' && preset.uid && latestDrafts.current.character?.uid !== preset.uid) {
          updateDrafts((previous) => ({ ...previous, character: { ...preset } }))
        }
        await flushDrafts()
        const result = await api('sync')
        if (!mounted.current) return { written: 0, updated: 0 }
        acceptProject(result, result.drafts || latestDrafts.current)
        const report = result.report || {}
        return {
          written: (report.written || []).length,
          updated: (report.updated || []).length,
          conflicts: (report.conflicts || []).length,
        }
      }

      useEffect(() => {
        mounted.current = true
        const beforeUnload = (event) => {
          if (!dirtyRef.current) return
          event.preventDefault()
          event.returnValue = ''
        }
        window.addEventListener('beforeunload', beforeUnload)
        return () => {
          mounted.current = false
          window.removeEventListener('beforeunload', beforeUnload)
          // Panel disposal does not destroy the page: finish the captured write.
          flushDrafts().catch((err) => console.error('Mod Studio: draft save on disposal failed', err))
        }
      }, [])

      const loadImages = useCallback(async () => {
        const epoch = projectEpoch.current
        try {
          const result = await api('assets', { projectRoot: projectRoot.current })
          if (mounted.current && epoch === projectEpoch.current) setImages(result.images || [])
        } catch {
          if (mounted.current && epoch === projectEpoch.current) setImages([])
        }
      }, [])

      const loadSource = useCallback(async () => {
        try {
          const result = await api('source-state')
          if (mounted.current) setSource(result.state)
        } catch {
          if (mounted.current) setSource({ configured: false, exists: false, hasProject: false })
        }
      }, [])

      const loadState = useCallback(async () => {
        try {
          const epoch = projectEpoch.current
          const startedRevision = revision.current
          const result = await api('state')
          if (!mounted.current || epoch !== projectEpoch.current || startedRevision !== revision.current || operation.current) return
          const loaded = { ...emptyDrafts(), ...(result.drafts || {}) }
          const local = result.project?.root ? readLocalDesign(result.project.root) : []
          if (Array.isArray(result.drafts?.design) && result.drafts.design.length > 0) {
            if (result.project?.root && !dirtyRef.current) writeLocalDesign(result.project.root, result.drafts.design)
          } else if (local.length > 0) {
            loaded.design = local
            setDirty(true)
          }
          // A source refresh must not replace unsaved local drafts.
          if (dirtyRef.current && projectRoot.current === result.project?.root) {
            setState(result)
          } else {
            acceptProject(result, loaded, local.length > 0 && !result.drafts?.design?.length)
          }
          if (result.project?.root) loadImages()
        } catch (err) {
          if (mounted.current) setError(err.message)
        }
      }, [loadImages])

      useEffect(() => { loadState() }, [loadState])
      useEffect(() => { loadSource() }, [loadSource])
      useEffect(() => { latestDrafts.current = drafts }, [drafts])

      useEffect(() => {
        if (!dirty || busy) return
        setSaveState('saving')
        const epoch = projectEpoch.current
        const timer = setTimeout(async () => {
          if (operation.current || epoch !== projectEpoch.current) return
          try {
            await flushDrafts()
          } catch (err) {
            if (mounted.current && epoch === projectEpoch.current) { setSaveState('error'); setError(err.message) }
          }
        }, 900)
        return () => clearTimeout(timer)
      }, [drafts, dirty, busy])

      const renderedEpoch = projectEpoch.current
      const updateDrafts = (updater) => {
        if (operation.current || renderedEpoch !== projectEpoch.current) return
        dirtyRef.current = true
        revision.current += 1
        const next = typeof updater === 'function' ? updater(latestDrafts.current) : updater
        latestDrafts.current = next
        if (next.design && projectRoot.current) writeLocalDesign(projectRoot.current, next.design)
        setDrafts(next)
        setDirty(true)
        setNotice(null)
      }

      const setProject = async (root) => {
        if (operation.current) return
        operation.current = true
        setBusy(true); setError(null)
        try {
          await flushDrafts()
          const result = await api('set-project', { root })
          if (!mounted.current) return
          const loaded = { ...emptyDrafts(), ...(result.drafts || {}) }
          const local = result.project?.root ? readLocalDesign(result.project.root) : []
          if (Array.isArray(result.drafts?.design) && result.drafts.design.length > 0) {
            if (result.project?.root && !dirtyRef.current) writeLocalDesign(result.project.root, result.drafts.design)
          } else if (local.length > 0) {
            loaded.design = local
            setDirty(true)
          }
          acceptProject(result, loaded, local.length > 0 && !result.drafts?.design?.length)
          setTab('overview'); setManualOpen(false); setManual('')
          if (result.project?.root) loadImages()
        } catch (err) {
          if (mounted.current) { setError(err.message); if (dirtyRef.current) setSaveState('error') }
        } finally {
          operation.current = false
          if (mounted.current) setBusy(false)
        }
      }

      const choose = async () => {
        setError(null)
        try {
          const picked = await pickDirectory()
          if (picked) await setProject(picked)
        } catch (err) {
          setManualOpen(true); setError(err.message)
        }
      }

      const removeProject = async () => {
        if (operation.current) return
        operation.current = true
        setBusy(true); setError(null)
        try {
          await flushDrafts()
          const result = await api('clear-project', { projectRoot: projectRoot.current })
          if (!mounted.current) return
          acceptProject(result, emptyDrafts())
          setImages([])
          setActiveMedia(null)
          setTab('overview')
          setConfirmRemove(false)
          setManualOpen(false)
          setManual('')
          setNotice(t('project.removeBody'))
          await loadSource()
        } catch (err) {
          if (mounted.current) { setError(err.message); if (dirtyRef.current) setSaveState('error') }
        } finally {
          operation.current = false
          if (mounted.current) setBusy(false)
        }
      }

      // "Generate a preset from a detailed design": parse the chosen document for
      // one content kind, surface missing terms and name collisions, then import
      // the ready candidates with collision-free class names.
      const openDesignGen = (kind) => {
        const docs = state?.project?.docs || []
        setDesignGen({
          kind,
          docPath: docs[0]?.path || '',
          candidates: null,
          error: null,
          busy: false,
          selected: new Set(),
          acceptRename: true,
        })
      }
      const updateDesignGen = (patch) => setDesignGen((current) => (current ? { ...current, ...patch } : current))
      const runDesignParse = async () => {
        const current = designGenRef.current
        if (!current?.docPath) return
        updateDesignGen({ busy: true, error: null, candidates: null })
        try {
          const result = await api('parse-design', { path: current.docPath, kinds: [current.kind] })
          const candidates = result.candidates || []
          updateDesignGen({
            busy: false,
            candidates,
            selected: new Set(candidates.filter((candidate) => candidate.ready).map((candidate) => candidate.id)),
          })
        } catch (err) {
          updateDesignGen({ busy: false, error: err.message })
        }
      }
      const runDesignImport = async () => {
        const current = designGenRef.current
        if (!current?.candidates) return
        const chosen = current.candidates.filter((candidate) => current.selected.has(candidate.id) && candidate.ready)
        if (chosen.length === 0) return
        updateDesignGen({ busy: true, error: null })
        try {
          const payload = chosen.map((candidate) => {
            const className = candidate.duplicate && current.acceptRename ? candidate.suggestion : candidate.className
            return { ...candidate, className, preset: { ...candidate.preset, className } }
          })
          const result = await api('import-presets', { candidates: payload, drafts: latestDrafts.current, projectRoot: projectRoot.current })
          if (!mounted.current) return
          latestDrafts.current = result.drafts
          setDrafts(result.drafts)
          dirtyRef.current = false
          setDirty(false)
          setNotice(fill(t('designGen.imported'), { count: (result.imported || []).length }))
          setDesignGen(null)
        } catch (err) {
          updateDesignGen({ busy: false, error: err.message })
        }
      }
      const toggleDesignCandidate = (id) => setDesignGen((current) => {
        if (!current) return current
        const selected = new Set(current.selected)
        if (selected.has(id)) selected.delete(id); else selected.add(id)
        return { ...current, selected }
      })
      const designGenReady = designGen?.candidates?.filter((candidate) => candidate.ready && designGen.selected.has(candidate.id)) || []
      const panelDocs = state?.project?.docs || []
      // Pool and character mutations go through the host: they touch project files
      // and the ownership manifest, not just the draft.
      const runHostAction = async (action, body, noticeText) => {
        if (operation.current) return null
        operation.current = true
        setBusy(true); setError(null)
        try {
          await flushDrafts()
          const result = await api(action, { ...body, projectRoot: projectRoot.current })
          if (!mounted.current) return result
          if (result.project) setState(result)
          if (noticeText) setNotice(noticeText)
          loadImages()
          return result
        } catch (err) {
          if (mounted.current) setError(err.message)
          return null
        } finally {
          operation.current = false
          if (mounted.current) setBusy(false)
        }
      }

      const createPool = async (kind, className) => {
        const result = await runHostAction('create-pool', { kind, className }, `${t('pool.create')}: ${className}`)
        return result
      }

      const deletePool = async (kind, className) => {
        const result = await runHostAction('delete-pool', { kind, className }, `${t('pool.delete')}: ${className}`)
        return result
      }

      const deleteCharacter = async (className) => {
        const result = await runHostAction('delete-character', { className, drafts: latestDrafts.current }, `${t('character.deleteDone')}: ${className}`)
        if (!result) return null
        // Never rebuild the panel from a partial payload: acceptProject derives the
        // project root from result.project, and losing it ejects the whole project.
        if (result.project) acceptProject(result, { ...emptyDrafts(), ...(result.drafts || {}) })
        else await loadState()
        return result
      }

      const compileProject = async () => {
        setCompiling(true); setError(null)
        try {
          const result = await api('compile-project', { projectRoot: projectRoot.current })
          if (!mounted.current) return result
          setNotice(result.passed ? t('overview.compileOk') : t('overview.compileFail'))
          return result
        } catch (err) {
          if (mounted.current) setError(err.message)
          return null
        } finally {
          if (mounted.current) setCompiling(false)
        }
      }

      const rescan = async () => {
        if (operation.current) return
        operation.current = true
        const epoch = projectEpoch.current
        setBusy(true)
        try {
          const result = await api('scan', { projectRoot: projectRoot.current })
          if (mounted.current && epoch === projectEpoch.current) {
            setState(result)
            setActiveMedia(result.project)
            // Keep the local editable draft; only refresh the server's project snapshot.
            setNotice(`${t('overview.scan')}: ${result.scan.filesScanned} files`)
            loadImages()
          }
        } catch (err) {
          if (mounted.current) setError(err.message)
        } finally {
          operation.current = false
          if (mounted.current) setBusy(false)
        }
      }

      // Detection, not generation: the project snapshot is refreshed whenever the
      // panel regains attention, so classes added by hand (or by another tool)
      // appear without pressing anything. It stays silent and never touches drafts.
      const autoRescan = async () => {
        if (operation.current || !projectRoot.current) return
        const epoch = projectEpoch.current
        try {
          const result = await api('scan', { projectRoot: projectRoot.current })
          if (mounted.current && epoch === projectEpoch.current && !operation.current) {
            setState(result)
            setActiveMedia(result.project)
          }
        } catch {
          // A silent refresh must never surface an error over the user's drafts.
        }
      }

      useEffect(() => {
        const refresh = () => { if (document.visibilityState !== 'hidden') autoRescan() }
        window.addEventListener('focus', refresh)
        document.addEventListener?.('visibilitychange', refresh)
        return () => {
          window.removeEventListener('focus', refresh)
          document.removeEventListener?.('visibilitychange', refresh)
        }
      }, [])

      const runSync = async () => {
        if (operation.current) return
        operation.current = true
        setConfirmSync(false); setBusy(true); setError(null); setNotice(null)
        try {
          await flushDrafts()
          const result = await api('sync', { drafts: latestDrafts.current, projectRoot: projectRoot.current })
          if (!mounted.current) return
          acceptProject(result, { ...emptyDrafts(), ...(result.drafts || latestDrafts.current) })
          setNotice(t('sync.report') + ': ' + formatTime(result.report?.at))
          loadImages()
        } catch (err) {
          if (mounted.current) { setError(err.message); if (dirtyRef.current) setSaveState('error') }
        } finally {
          operation.current = false
          if (mounted.current) setBusy(false)
        }
      }

      const importDesignPresets = async (candidates) => {
        const epoch = projectEpoch.current
        await flushDrafts()
        const result = await api('import-presets', {
          candidates,
          drafts: latestDrafts.current,
          projectRoot: projectRoot.current,
        })
        if (!mounted.current || epoch !== projectEpoch.current) return result
        latestDrafts.current = result.drafts
        revision.current += 1
        setDrafts(result.drafts)
        dirtyRef.current = false
        setDirty(false)
        setSaveState('saved')
        return result
      }

      const handleProjectCreated = (result) => {
        if (!result?.opened || !result.project) {
          setNotice(`${t('project.createdNotOpened')}: ${result?.root || ''}`)
          return
        }
        acceptProject(result, { ...emptyDrafts(), ...(result.drafts || {}) })
        setTab('overview')
        setNewProjectOpen(false)
        setNotice(`${t('project.created')}: ${result.project.modName || result.project.modId || result.root}`)
        loadImages()
      }

      const renderTab = () => {
        if (!state || !state.project) return null
        if (tab === 'source') return h(SourceAreaPage, { t, status: source, pickDirectory, onStatus: (next) => { setSource(next); if (state.project) loadState() } })
        if (tab === 'tips') return h(HoverTipsPage, { t, project: state.project, drafts, onTipsChange: (items) => updateDrafts((previous) => ({ ...previous, tips: items })) })
        if (tab === 'overview') return h(OverviewPage, { t, state, drafts, compiling, onCompile: compileProject, onSaveSettings: async (settings) => { const next = await api('project-settings', settings); setState(next) }, onCreateEnum: () => setEnumOpen(true) })
        if (tab === 'design') return h(DesignPage, { t, docs: drafts.design || [], project: state.project, drafts, onImported: importDesignPresets, onChange: (items) => updateDrafts((previous) => ({ ...previous, design: typeof items === 'function' ? items(previous.design || []) : items })) })
        if (tab === 'character') return h(CharacterPage, { onGenerateFromDesign: openDesignGen,
          t, character: drafts.character, characters: drafts.characters || [], project: state.project, state,
          onChange: (value) => updateDrafts((previous) => ({ ...previous, character: value })),
          onCreate: () => {
            const character = newCharacter()
            const reserved = (state.scan?.items || []).filter((item) => !item.isGenerated).map((item) => item.className)
            updateDrafts((previous) => ({
              ...previous,
              character,
              cards: [...(previous.cards || []), ...defaultStarterCards(character, previous.cards || [], reserved)],
            }))
          },
          onSave: () => updateDrafts((previous) => saveCharacterPreset(previous)),
          onLoad: (entry) => updateDrafts((previous) => ({ ...previous, character: { ...entry } })),
          onDeletePreset: (entry) => updateDrafts((previous) => ({
            ...previous,
            characters: (previous.characters || []).filter((item) => item.uid !== entry.uid),
            character: previous.character?.uid === entry.uid ? null : previous.character,
          })),
          onGenerate: generatePreset,
          onRescan: rescan,
          onDeleteCharacter: deleteCharacter,
        })
        if (tab === 'cards') return h(CardsPage, { onGenerateFromDesign: openDesignGen,
          t, drafts, presets: cardArchetypes(t), project: state.project, state, images, settings: drafts.settings || {}, onGenerate: generatePreset,
          onCreatePool: createPool, onDeletePool: deletePool, busy,
          onChange: (items) => updateDrafts((previous) => ({ ...previous, cards: items })),
          onKeywordsChange: (items) => updateDrafts((previous) => ({ ...previous, keywords: items })),
          onVariablesChange: (items) => updateDrafts((previous) => ({ ...previous, variables: items })),
          onTipsChange: (items) => updateDrafts((previous) => ({ ...previous, tips: items })),
          onPowersChange: (items) => updateDrafts((previous) => ({ ...previous, powers: items })),
          onSettings: (patch) => updateDrafts((previous) => ({ ...previous, settings: { ...(previous.settings || {}), ...patch } })),
        })
        if (tab === 'powers') return h(PowersPage, { onGenerateFromDesign: openDesignGen, t, drafts, project: state.project, state, images, onGenerate: generatePreset, onChange: (items) => updateDrafts((previous) => ({ ...previous, powers: items })) })
        if (tab === 'relics') return h(RelicsPage, { onGenerateFromDesign: openDesignGen, t, drafts, project: state.project, state, images, onGenerate: generatePreset, onCreatePool: createPool, onDeletePool: deletePool, busy, onVariablesChange: (items) => updateDrafts((previous) => ({ ...previous, variables: items })), onTipsChange: (items) => updateDrafts((previous) => ({ ...previous, tips: items })), onChange: (items) => updateDrafts((previous) => ({ ...previous, relics: items })) })
        if (tab === 'potions') return h(PotionsPage, { onGenerateFromDesign: openDesignGen, t, drafts, project: state.project, state, images, onGenerate: generatePreset, onCreatePool: createPool, onDeletePool: deletePool, busy, onChange: (items) => updateDrafts((previous) => ({ ...previous, potions: items })) })
        if (tab === 'events') return h(SimpleLibraryPage, { onGenerateFromDesign: openDesignGen, t, kind: 'events', title: t('tab.events'), items: drafts.events, projectEntries: state.project.events, state, images, onGenerate: generatePreset, onChange: (items) => updateDrafts((previous) => ({ ...previous, events: items })) })
        if (tab === 'enchantments') return h(EnchantmentsPage, { onGenerateFromDesign: openDesignGen, t, drafts, project: state.project, state, images, onGenerate: generatePreset, onChange: (items) => updateDrafts((previous) => ({ ...previous, enchantments: items })) })
        if (tab === 'code') return h(CodePage, { t, scan: state.scan })
        if (tab === 'console') return h(ConsolePage, { t })
        if (tab === 'knowledge') return h(KnowledgePage, { t })
        if (tab === 'more') return h(MorePage, { t })
        return null
      }

      if (!state || source === null) {
        return h('section', { className: 'ms2-root' }, h('style', null, STYLES),
          h('div', { className: 'ms2-onboarding' }, h(Empty, { t }, error || t('common.loading'))))
      }

      if (!state.project) {
        const sourceReady = Boolean(source?.configured && source?.exists && source?.hasProject)
        return h('section', { className: 'ms2-root' }, h('style', null, STYLES),
          h('header', { className: 'ms2-header' },
            h('div', { className: 'ms2-brand' },
              h('span', { className: 'ms2-brandMark' }, h(Icon, { name: 'wand', size: 20 })),
              h('div', null, h('h1', null, t('title')), h('span', null, t('subtitle'))),
            ),
          ),
          h('div', { className: 'ms2-onboarding ms2-sourceOnboarding' },
            sourceReady
              ? h('div', { className: 'ms2-welcome' },
                h('div', { className: 'ms2-welcomeArt' }, h(Icon, { name: 'cards', size: 70 })),
                h('h2', null, t('noProject.title')),
                h('p', null, t('noProject.body')),
                h('p', { className: 'ms2-hint' }, h(Icon, { name: 'folder', size: 13 }), ` ${t('source.title')}: ${source.root}`),
                h('div', { className: 'ms2-actionsRow' },
                  h('button', { type: 'button', className: 'ms2-btn accent', onClick: choose, disabled: busy }, h(Icon, { name: 'folder', size: 15 }), t('project.choose')),
                  h('button', { type: 'button', className: 'ms2-btn', onClick: () => setNewProjectOpen(true), disabled: busy }, h(Icon, { name: 'plus', size: 15 }), t('project.new')),
                  h('button', { type: 'button', className: 'ms2-btn', onClick: () => setManualOpen((open) => !open) }, t('project.path')),
                ),
                manualOpen ? h('div', { className: 'ms2-manual' },
                  h('input', { className: 'ms2-input', value: manual, placeholder: t('project.pathPlaceholder'), onChange: (event) => setManual(event.target.value), onKeyDown: (event) => { if (event.key === 'Enter') setProject(manual) } }),
                  h('button', { type: 'button', className: 'ms2-btn accent', disabled: busy || manual.trim() === '', onClick: () => setProject(manual) }, t('project.save')),
                ) : null,
                error ? h('p', { className: 'ms2-errorText' }, error) : null,
              )
              : h(SourceAreaPage, {
                t, status: source, pickDirectory,
                onStatus: (next) => { setSource(next); if (next?.configured && next?.hasProject) loadState() },
              }),
          ),
          newProjectOpen ? h(NewProjectModal, {
            t,
            onClose: () => setNewProjectOpen(false),
            pickDirectory,
            onCreated: handleProjectCreated,
          }) : null,
        )
      }

      return h('section', { className: 'ms2-root' },
        h('style', null, STYLES),
        h('header', { className: 'ms2-header' },
          h('div', { className: 'ms2-brand' },
            h('span', { className: 'ms2-brandMark' }, h(Icon, { name: 'wand', size: 20 })),
            h('div', null, h('h1', null, t('title')), h('span', null, t('subtitle'))),
          ),
          h('div', { className: 'ms2-projectChip', title: state.project.root },
            h(Icon, { name: 'folder', size: 14 }),
            h('span', null, state.project.modName || state.project.modId || state.project.root),
            h('code', null, state.project.root),
          ),
          h('div', { className: 'ms2-headerActions' },
            h('span', { className: `ms2-saveState ${saveState}` }, saveState === 'saving' ? t('sync.saving') : dirty ? t('sync.dirty') : t('sync.saved')),
            h('button', { type: 'button', className: 'ms2-iconBtn', title: t('project.new'), onClick: () => setNewProjectOpen(true), disabled: busy }, h(Icon, { name: 'plus', size: 16 })),
            h('button', { type: 'button', className: 'ms2-iconBtn', title: t('project.choose'), onClick: choose, disabled: busy }, h(Icon, { name: 'folder', size: 16 })),
            h('button', { type: 'button', className: 'ms2-iconBtn', title: t('project.refresh'), onClick: rescan, disabled: busy }, h(Icon, { name: 'refresh', size: 16 })),
            h('button', { type: 'button', className: 'ms2-iconBtn danger', title: t('project.remove'), onClick: () => setConfirmRemove(true), disabled: busy }, h(Icon, { name: 'trash', size: 16 })),
            h('button', { type: 'button', className: 'ms2-btn accent', onClick: () => setConfirmSync(true), disabled: busy }, h(Icon, { name: 'save', size: 15 }), busy ? t('sync.running') : t('sync.button')),
          ),
        ),
        h('div', { className: 'ms2-shell' },
          h('nav', { className: 'ms2-nav' },
            NAV_GROUPS.map((group) => h('div', { key: group.label, className: 'ms2-navGroup' },
              h('span', { className: 'ms2-navGroupLabel' }, t(group.label)),
              group.items.map(([key, icon]) => h('button', {
                key, type: 'button', className: `ms2-navItem${tab === key ? ' is-active' : ''}`, onClick: () => setTab(key),
              }, h(Icon, { name: icon, size: 16 }), h('span', null, t(`tab.${key}`)))),
            )),
          ),
          h('main', { className: 'ms2-main' },
            confirmSync ? h('div', { className: 'ms2-confirm' },
              h('div', null, h('strong', null, t('sync.confirmTitle')), h('p', { className: 'ms2-hint' }, t('sync.confirmBody'))),
              h('div', { className: 'ms2-actionsRow' },
                h('button', { type: 'button', className: 'ms2-btn accent', onClick: runSync }, t('sync.confirm')),
                h('button', { type: 'button', className: 'ms2-btn', onClick: () => setConfirmSync(false) }, t('sync.cancel')),
              ),
            ) : null,
            confirmRemove ? h('div', { className: 'ms2-confirm' },
              h('div', null, h('strong', null, t('project.removeTitle')), h('p', { className: 'ms2-hint' }, t('project.removeBody'))),
              h('div', { className: 'ms2-actionsRow' },
                h('button', { type: 'button', className: 'ms2-btn danger', onClick: removeProject, disabled: busy }, h(Icon, { name: 'trash', size: 14 }), t('project.removeConfirm')),
                h('button', { type: 'button', className: 'ms2-btn', onClick: () => setConfirmRemove(false), disabled: busy }, t('common.cancel')),
              ),
            ) : null,
            enumOpen ? h(EnumModal, {
              t,
              onClose: () => setEnumOpen(false),
              onCreated: (result) => setQuickMessage(`${t('quick.enum')}: ${result.file || t('console.ok')}`),
            }) : null,
            designGen ? h(Modal, { title: t('designGen.title'), onClose: () => { if (!designGen.busy) setDesignGen(null) }, wide: true },
              h(React.Fragment, null,
                h('p', { className: 'ms2-hint' }, t('designGen.hint')),
                panelDocs.length === 0
                  ? h('p', { className: 'ms2-hint' }, t('designGen.noDocs'))
                  : h('div', { className: 'ms2-designGenBar' },
                    h(SelectInput, {
                      value: designGen.docPath,
                      options: panelDocs.map((doc) => doc.path),
                      labels: Object.fromEntries(panelDocs.map((doc) => [doc.path, doc.name])),
                      onChange: (event) => updateDesignGen({ docPath: event.target.value, candidates: null }),
                    }),
                    h('button', { type: 'button', className: 'ms2-btn accent', disabled: designGen.busy || !designGen.docPath, onClick: runDesignParse },
                      h(Icon, { name: 'wand', size: 14 }), designGen.busy ? t('designGen.parsing') : t('designGen.parse')),
                  ),
                designGen.error ? h('p', { className: 'ms2-errorText' }, designGen.error) : null,
                designGen.candidates
                  ? (designGen.candidates.length === 0
                    ? h('p', { className: 'ms2-hint' }, t('designGen.noCandidates'))
                    : h('div', { className: 'ms2-designGenList' }, designGen.candidates.map((candidate) => {
                      const ready = candidate.ready !== false
                      return h('div', { key: candidate.id, className: `ms2-designGenRow${ready ? '' : ' is-blocked'}` },
                        h('label', { className: 'ms2-designGenHead' },
                          h('input', {
                            type: 'checkbox', checked: designGen.selected.has(candidate.id), disabled: !ready,
                            onChange: () => toggleDesignCandidate(candidate.id),
                          }),
                          h('strong', null, candidate.name),
                          h('code', null, candidate.className),
                          h('span', { className: 'ms2-pill muted' }, `${Math.round((candidate.confidence || 0) * 100)}%`),
                          ready
                            ? h('span', { className: 'ms2-pill' }, t('designGen.ready'))
                            : h('span', { className: 'ms2-pill warn' }, t('designGen.missingTitle')),
                        ),
                        ready ? null : h('div', { className: 'ms2-designGenMissing' },
                          h('span', null, t('designGen.missingHint')),
                          h('ul', null, (candidate.missing || []).map((entry) => h('li', { key: entry.key }, `${entry.label} · ${entry.hint}`))),
                        ),
                        candidate.duplicate ? h('div', { className: 'ms2-designGenDuplicate' },
                          h(Icon, { name: 'alert', size: 13 }),
                          h('span', null, `${t('designGen.duplicateTitle')}: ${candidate.duplicate.className}`),
                          h('span', null, fill(t('designGen.duplicateRule'), { name: candidate.duplicate.suggestion })),
                          h('label', { className: 'ms2-check' },
                            h('input', { type: 'checkbox', checked: designGen.acceptRename, onChange: (event) => updateDesignGen({ acceptRename: event.target.checked }) }),
                            t('designGen.acceptRename')),
                        ) : null,
                      )
                    })))
                  : h('p', { className: 'ms2-hint' }, t('designGen.needsParse')),
                h('div', { className: 'ms2-modalActions' },
                  h('button', { type: 'button', className: 'ms2-btn', disabled: designGen.busy, onClick: () => setDesignGen(null) }, t('common.cancel')),
                  h('button', { type: 'button', className: 'ms2-btn accent', disabled: designGen.busy || designGenReady.length === 0, onClick: runDesignImport },
                    fill(t('designGen.generate'), { count: designGenReady.length })),
                ),
              ),
            ) : null,
            newProjectOpen ? h(NewProjectModal, {
              t,
              onClose: () => setNewProjectOpen(false),
              pickDirectory,
              onCreated: handleProjectCreated,
            }) : null,
            notice ? h('div', { className: 'ms2-notice' }, h(Icon, { name: 'checkCircle', size: 14 }), notice) : null,
            error ? h('div', { className: 'ms2-errorBar' }, h(Icon, { name: 'alert', size: 14 }), error,
              dirty ? h('button', { type: 'button', className: 'ms2-btn', disabled: busy, onClick: async () => { try { setSaveState('saving'); await flushDrafts(); setError(null) } catch (err) { setSaveState('error'); setError(err.message) } } }, t('common.retry')) : null,
              h('button', { type: 'button', className: 'ms2-iconBtn', onClick: () => setError(null) }, h(Icon, { name: 'close', size: 14 }))) : null,
            h(SyncReport, { t, report: state.lastSync }),
            h('fieldset', { className: 'ms2-body', disabled: busy, style: { border: 0, margin: 0, padding: 0, minWidth: 0 } }, renderTab()),
          ),
        ),
      )
    }

    const STYLES = `
.ms2-root{display:flex;flex-direction:column;height:100%;min-height:0;background:
  radial-gradient(900px 500px at 85% -10%, color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent), transparent 65%),
  radial-gradient(700px 420px at -10% 15%, color-mix(in srgb, var(--dsw-alias-state-success-primary) 7%, transparent), transparent 60%),
  var(--dsw-alias-bg-base);
  color:var(--dsw-alias-label-primary);font-size:15px;font-family:"Segoe UI","Microsoft YaHei","PingFang SC",system-ui,sans-serif;line-height:1.55;}
.ms2-root *{box-sizing:border-box;}
.ms2-icon{flex:0 0 auto;display:block;}
.ms2-header{display:flex;align-items:center;gap:14px;padding:12px 20px;border-bottom:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb, var(--dsw-alias-bg-layer-1) 92%, transparent);backdrop-filter:blur(8px);flex:0 0 auto;min-height:64px;}
.ms2-brand{display:flex;align-items:center;gap:11px;min-width:0;}
.ms2-brandMark{width:38px;height:38px;border-radius:12px;display:flex;align-items:center;justify-content:center;color:#fff;background:linear-gradient(135deg,#7c6cff,#4aa8ff);box-shadow:0 6px 18px color-mix(in srgb,#7c6cff 35%,transparent);}
.ms2-brand h1{font-size:17px;font-weight:650;margin:0;letter-spacing:.2px;}
.ms2-brand span{font-size:12px;color:var(--dsw-alias-label-secondary);}
.ms2-projectChip{display:flex;align-items:center;gap:7px;min-width:0;padding:6px 11px;border:1px solid var(--dsw-alias-border-l1);border-radius:9px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12.5px;}
.ms2-projectChip span{font-weight:600;color:var(--dsw-alias-label-primary);white-space:nowrap;}
.ms2-projectChip code{font-family:ui-monospace,Consolas,monospace;font-size:11.5px;max-width:34vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-headerActions{display:flex;align-items:center;gap:7px;margin-left:auto;flex:0 0 auto;}
.ms2-saveState{font-size:12px;color:var(--dsw-alias-label-secondary);white-space:nowrap;margin-right:2px;}
.ms2-saveState.error{color:var(--dsw-alias-state-error-primary);}
.ms2-shell{flex:1 1 auto;display:flex;min-height:0;}
.ms2-nav{flex:0 0 224px;padding:14px 10px;border-right:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb, var(--dsw-alias-bg-layer-1) 72%, transparent);overflow:auto;}
.ms2-navGroup{display:flex;flex-direction:column;gap:2px;margin-bottom:14px;}
.ms2-navGroupLabel{font-size:11px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:var(--dsw-alias-label-secondary);padding:0 10px 6px;opacity:.8;}
.ms2-navItem{display:flex;align-items:center;gap:9px;padding:9px 10px;border:0;border-radius:9px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:14px;cursor:pointer;text-align:left;position:relative;transition:background .14s,color .14s;}
.ms2-navItem:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);}
.ms2-navItem.is-active{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 18%,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-primary);font-weight:600;}
.ms2-navItem.is-active .ms2-icon{color:var(--dsw-alias-brand-primary);}
.ms2-navItem.is-active:before{content:"";position:absolute;left:-10px;top:8px;bottom:8px;width:3px;border-radius:0 3px 3px 0;background:var(--dsw-alias-brand-primary);}
.ms2-main{flex:1 1 auto;min-width:0;min-height:0;display:flex;flex-direction:column;}
.ms2-body{flex:1 1 auto;min-height:0;display:flex;}
.ms2-page{flex:1 1 auto;display:flex;flex-direction:column;min-height:0;min-width:0;padding:18px 22px;gap:12px;overflow:auto;overscroll-behavior:contain;}
.ms2-page.ms2-scroll{overflow:auto;}
/* Scrollable pages keep every panel at its natural height; without this the
   preset editor squeezes the character hero and its portrait/text misalign. */
.ms2-page.ms2-scroll>*{flex:0 0 auto;}
.ms2-pageHead{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex:0 0 auto;}
.ms2-pageTitle h2{font-size:20px;font-weight:650;margin:0 0 3px;letter-spacing:.2px;}
.ms2-pageTitle p{font-size:13px;color:var(--dsw-alias-label-secondary);margin:0;max-width:72ch;}
.ms2-pageActions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end;}
.ms2-actionsRow{display:flex;align-items:center;gap:7px;flex-wrap:wrap;}
.ms2-btn{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 13px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:13.5px;font-weight:500;cursor:pointer;white-space:nowrap;transition:background .14s,border-color .14s,transform .12s;}
.ms2-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l2);}
.ms2-btn:active:not(:disabled){transform:translateY(1px);}
.ms2-btn:disabled{opacity:.45;cursor:default;}
.ms2-btn.accent{background:linear-gradient(135deg,#6a5cff,#3f8cff);border-color:transparent;color:#fff;font-weight:600;box-shadow:0 2px 8px rgba(72,91,255,.28);}
.ms2-btn.accent:hover:not(:disabled){background:linear-gradient(135deg,#5a4ce8,#2f7ce8);box-shadow:0 4px 14px rgba(72,91,255,.36);}
.ms2-btn.danger{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,var(--dsw-alias-border-l1));}
.ms2-btn.tiny{height:28px;padding:0 9px;font-size:12px;border-radius:7px;}
.ms2-iconBtn{width:34px;height:34px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);cursor:pointer;}
.ms2-iconBtn:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);}
.ms2-iconBtn.danger{color:var(--dsw-alias-state-error-primary);}
.ms2-iconBtn:disabled{opacity:.45;cursor:default;}
.ms2-btn:focus-visible,.ms2-iconBtn:focus-visible,.ms2-navItem:focus-visible,.ms2-tab:focus-visible,.ms2-cardTile:focus-visible,.ms2-row:focus-visible,.ms2-input:focus{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;}
.ms2-input{height:34px;padding:0 10px;border-radius:7px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13.5px;min-width:0;font-family:inherit;}
.ms2-input::placeholder{color:var(--dsw-alias-label-secondary);opacity:.7;}
.ms2-textarea{height:auto;padding:8px 9px;resize:vertical;line-height:1.55;}
.ms2-descText{font-size:12.5px;}
.ms2-docText{min-height:300px;font-family:ui-monospace,Consolas,monospace;font-size:12px;}
.ms2-color{width:52px;padding:2px;height:32px;}
.ms2-hint{font-size:12.5px;line-height:1.6;color:var(--dsw-alias-label-secondary);margin:2px 0;}
.ms2-errorText{font-size:12px;color:var(--dsw-alias-state-error-primary);}
.ms2-subtabs{display:inline-flex;padding:3px;gap:2px;background:var(--dsw-alias-bg-layer-2);border-radius:9px;border:1px solid var(--dsw-alias-border-l1);}
.ms2-subtabs button{display:inline-flex;align-items:center;gap:5px;height:30px;padding:0 11px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:13px;cursor:pointer;}
.ms2-subtabs button.is-active{background:linear-gradient(135deg,#6a5cff,#3f8cff);color:#fff;box-shadow:0 2px 6px rgba(0,0,0,.18);font-weight:600;}
.ms2-presetRow{display:flex;gap:5px;flex-wrap:wrap;}
.ms2-chip{height:28px;padding:0 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:12.5px;cursor:pointer;}
.ms2-chip:hover{color:#fff;background:linear-gradient(135deg,#6a5cff,#3f8cff);border-color:transparent;}
.ms2-chip.is-active{color:#fff;background:linear-gradient(135deg,#3f8cff,#2f8f5b);border-color:transparent;font-weight:600;}
.ms2-toggleChip{font-size:12px;}
.ms2-poolSummary{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 2px;}
.ms2-poolChip{border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12px;padding:4px 10px;cursor:pointer;}
.ms2-poolChip:hover{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);}
.ms2-poolChip.is-active{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 18%,var(--dsw-alias-bg-layer-1));border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,transparent);color:var(--dsw-alias-label-primary);}
.ms2-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:0 0 auto;}
.ms2-toolbar.compact{gap:6px;}
.ms2-search{position:relative;display:flex;align-items:center;flex:1 1 260px;max-width:420px;}
.ms2-search .ms2-icon{position:absolute;left:9px;color:var(--dsw-alias-label-secondary);pointer-events:none;}
.ms2-search .ms2-input{width:100%;padding-left:30px;}
.ms2-toolbar .ms2-input:not(.ms2-search .ms2-input){width:auto;min-width:118px;}
.ms2-toolbar.compact .ms2-input{min-width:150px;}
.ms2-toolbar.compact .ms2-check{padding-top:0;}
.ms2-toolbarLabel{font-size:11.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap;margin-left:2px;}
.ms2-library{display:flex;gap:14px;flex:1 1 auto;min-height:0;min-width:0;}
.ms2-grid{flex:1 1 auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(172px,1fr));gap:14px;overflow:auto;align-content:start;padding:4px 6px 14px 3px;min-height:0;}
.ms2-grid.powers{grid-template-columns:repeat(auto-fill,minmax(190px,1fr));}
.ms2-cardTile{position:relative;display:block;padding:0;border:0;border-radius:14px;background:transparent;color:inherit;text-align:left;cursor:pointer;transition:transform .16s,filter .16s;isolation:isolate;}
.ms2-cardTile:hover{transform:translateY(-3px);filter:drop-shadow(0 12px 18px rgba(0,0,0,.28));}
.ms2-cardTile.is-selected .ms2-gameCard{box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-brand-primary) 85%,#fff),0 14px 30px rgba(0,0,0,.3);}
.ms2-gameCard{position:relative;width:100%;aspect-ratio:598/844;border-radius:13px;background:#1b1a19;overflow:hidden;isolation:isolate;--type-color:#b83c3c;--rarity-color:#9aa4b2;}
.ms2-gameCard[data-rarity="Basic"]{--rarity-color:#9aa4b2;}
.ms2-gameCard[data-rarity="Common"]{--rarity-color:#9aa4b2;}
.ms2-gameCard[data-rarity="Uncommon"]{--rarity-color:#49b6ff;}
.ms2-gameCard[data-rarity="Rare"]{--rarity-color:#f2b84b;}
.ms2-gameCard[data-rarity="Ancient"]{--rarity-color:#e6b84e;}
.ms2-gameCard[data-rarity="Event"]{--rarity-color:#59d6c8;}
.ms2-gameCard[data-rarity="Token"]{--rarity-color:#8fd0a8;}
.ms2-gameCard[data-rarity="Status"]{--rarity-color:#a7a59a;}
.ms2-gameCard[data-rarity="Curse"]{--rarity-color:#a06ad6;}
.ms2-gameCard[data-rarity="Quest"]{--rarity-color:#f0d36a;}
.ms2-gameCard.type-Attack{--type-color:#b83c3c;}
.ms2-gameCard.type-Skill{--type-color:#2f8da3;}
.ms2-gameCard.type-Power{--type-color:#3f8f5f;}
.ms2-gameCard.type-Status{--type-color:#8d8577;}
.ms2-gameCard.type-Curse{--type-color:#6b3f8a;}
.ms2-gameCard.type-Quest{--type-color:#b58a2e;}
.ms2-gameArt{position:absolute;left:7.2%;top:7.2%;width:85.6%;height:50.5%;overflow:hidden;background:radial-gradient(circle at 50% 40%,#3c3833,#171614);}
.ms2-gameArt img{width:100%;height:100%;object-fit:cover;display:block;}
.ms2-gameArtLetter{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:42px;font-weight:700;color:#b8ad9c;opacity:.24;}
.ms2-gameFrame{position:absolute;inset:0;width:100%;height:100%;object-fit:fill;pointer-events:none;z-index:2;filter:saturate(.9);}
.ms2-gameFrame.frame-skill{filter:hue-rotate(198deg) saturate(.7) brightness(1.06);}
.ms2-gameFrame.frame-power{filter:hue-rotate(108deg) saturate(.88) brightness(1.08);}
.ms2-gameFrame.frame-default{filter:grayscale(.85) brightness(.9);}
.ms2-gameFrame.frame-quest{filter:none;}
.ms2-gameFrame.frame-ancient{filter:none;}
.ms2-gameFrame.frame-custom{filter:none;}
.ms2-gameCost{position:absolute;top:3.4%;left:4.4%;z-index:5;min-width:28px;height:28px;padding:0 6px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:750;color:#fff;background:radial-gradient(circle at 35% 30%,#d95656,#8d2020 70%);border:2px solid rgba(255,235,220,.75);box-shadow:0 2px 5px rgba(0,0,0,.45);}
.ms2-gameRarityDot{position:absolute;top:4.4%;right:5.2%;z-index:5;width:12px;height:12px;border-radius:50%;background:var(--rarity-color);border:2px solid rgba(20,20,20,.55);box-shadow:0 0 0 1px rgba(255,255,255,.25);}
.ms2-gameBanner{position:absolute;left:4%;right:4%;top:44.2%;height:11.8%;z-index:4;display:flex;align-items:center;justify-content:center;padding:0 8%;background:linear-gradient(180deg,#eef1f5 0%,#c8d0da 45%,#98a4b3 55%,#d5dbe3 100%);border:1px solid rgba(55,60,70,.55);clip-path:polygon(2.5% 0,97.5% 0,100% 50%,97.5% 100%,2.5% 100%,0 50%);box-shadow:0 2px 3px rgba(0,0,0,.35);}
.ms2-gameBanner span{display:block;width:100%;text-align:center;font-size:14px;font-weight:700;color:#252a33;letter-spacing:.02em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-shadow:0 1px 0 rgba(255,255,255,.45);}
.ms2-gameTypeTag{position:absolute;top:57.6%;left:50%;transform:translateX(-50%);z-index:4;min-width:44px;padding:1px 10px;border-radius:3px;background:linear-gradient(180deg,color-mix(in srgb,var(--type-color) 78%,#fff),var(--type-color));border:1px solid rgba(0,0,0,.35);box-shadow:0 2px 3px rgba(0,0,0,.35);font-size:11px;font-weight:700;color:#fff;text-align:center;letter-spacing:.04em;}
.ms2-gameDescription{position:absolute;left:9%;right:9%;top:63.5%;bottom:7.5%;z-index:4;overflow:hidden;font-size:12px;line-height:1.55;color:#f2e8d8;text-shadow:0 1px 2px rgba(0,0,0,.85);white-space:pre-wrap;}
.ms2-gameStatus{position:absolute;right:5%;bottom:4.5%;z-index:6;transform:scale(.86);transform-origin:right bottom;}
.ms2-gameStatus .ms2-status{background:rgba(15,15,15,.72);backdrop-filter:blur(3px);}
.ms2-gameCard.is-large .ms2-gameBanner span{font-size:18px;}
.ms2-gameCard.is-large .ms2-gameTypeTag{font-size:12.5px;min-width:58px;}
.ms2-gameCard.is-large .ms2-gameDescription{font-size:15px;line-height:1.65;-webkit-line-clamp:8;}
.ms2-gameCard.is-large .ms2-gameCost{min-width:34px;height:34px;font-size:17px;}
.ms2-cardPreviewWrap{display:flex;flex-direction:column;align-items:center;gap:6px;}
.ms2-cardPreviewWrap .ms2-gameCard{width:100%;max-width:280px;}
.ms2-previewLabel{font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--dsw-alias-label-secondary);}
.ms2-cardDetailCard{display:flex;justify-content:center;margin:2px 0 4px;}
.ms2-cardDetailCard .ms2-gameCard{width:238px;flex:0 0 auto;}
.ms2-segmented{display:inline-flex;padding:3px;gap:2px;border-radius:8px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);}
.ms2-detailToggle{display:flex;align-items:center;gap:8px;margin:2px 0 4px;}
.ms2-segmented button{height:28px;padding:0 11px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12.5px;cursor:pointer;white-space:nowrap;}
.ms2-segmented button.is-active{background:linear-gradient(135deg,#6a5cff,#3f8cff);color:#fff;font-weight:600;}
.ms2-cardMeta{font-size:12px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-status{display:inline-flex;align-items:center;gap:4px;font-size:11px;white-space:nowrap;padding:1px 7px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);}
.ms2-status.is-synced{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 55%,transparent);}
.ms2-status.is-unsynced{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,transparent);}
.ms2-status.is-code{color:var(--dsw-alias-brand-primary);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,transparent);}
.ms2-status.is-draft{opacity:.8;}
.ms2-status.compact{padding:2px;border-radius:50%;background:rgba(15,15,15,.72);border-color:rgba(255,255,255,.18);}
.ms2-detailPane{flex:0 0 390px;min-height:0;overflow:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);padding:16px;}
.ms2-detail{display:flex;flex-direction:column;gap:11px;}
.ms2-detailArt{width:100%;aspect-ratio:250/190;border-radius:10px;overflow:hidden;background:var(--dsw-alias-bg-layer-2);display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary);}
.ms2-detailArt img{width:100%;height:100%;object-fit:cover;}
.ms2-detailArt.square{aspect-ratio:1;max-width:150px;margin:0 auto;}
.ms2-detailHead{display:flex;flex-direction:column;gap:6px;}
.ms2-detailHead h3{font-size:18px;margin:0;line-height:1.3;}
.ms2-pills{display:flex;align-items:center;gap:5px;flex-wrap:wrap;}
.ms2-pill{font-size:11.5px;padding:2px 9px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 16%,var(--dsw-alias-bg-base));color:var(--dsw-alias-label-primary);border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 38%,transparent);white-space:nowrap;}
.ms2-pill.muted{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);border-color:var(--dsw-alias-border-l1);}
.ms2-desc{font-size:14px;line-height:1.75;color:var(--dsw-alias-label-primary);white-space:pre-wrap;margin:0;}
.ms2-rt-gold{color:#d98f1f;font-weight:650;}
.ms2-rt-blue{color:#2f7fe0;font-weight:650;}
.ms2-rt-red{color:#d54848;font-weight:650;}
.ms2-rt-purple{color:#8a5bd6;font-weight:650;}
.ms2-rt-green{color:#2f8f5b;font-weight:650;}
.ms2-gameDescription .ms2-rt-gold,.ms2-gameDescription .ms2-rt-blue,.ms2-gameDescription .ms2-rt-red,.ms2-gameDescription .ms2-rt-purple,.ms2-gameDescription .ms2-rt-green{text-shadow:0 1px 2px rgba(0,0,0,.9);}
.ms2-gameDescription .ms2-rt-gold{color:#f5c451;}
.ms2-gameDescription .ms2-rt-blue{color:#7fc0ff;}
.ms2-gameDescription .ms2-rt-red{color:#ff8a8a;}
.ms2-gameDescription .ms2-rt-purple{color:#c9a2ff;}
.ms2-gameDescription .ms2-rt-green{color:#82e0a8;}
.ms2-gameDescription .ms2-rich{display:block;}
.ms2-rt-img{display:inline-block;height:1.35em;width:auto;max-width:2.4em;vertical-align:-.22em;margin:0 2px;object-fit:contain;filter:drop-shadow(0 1px 1px rgba(0,0,0,.45));}
.ms2-flavor{font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary);font-style:italic;margin:0;}
.ms2-projectSettings{margin:12px 0;}
.ms2-projectSettings .ms2-pills{align-items:center;}
.ms2-projectSettings .ms2-pill{gap:4px;}
.ms2-projectSettings .ms2-pill .ms2-iconBtn{padding:0;width:16px;height:16px;}
.ms2-warnText{color:#d9a441;}
.ms2-smart{background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:9px;}
.ms2-smart strong{font-size:11px;color:var(--dsw-alias-label-secondary);}
.ms2-smart p{margin:4px 0 0;font-size:12.5px;line-height:1.6;white-space:pre-wrap;}
.ms2-detailStats{display:flex;gap:6px;flex-wrap:wrap;}
.ms2-statPill{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;padding:3px 8px;border-radius:7px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);}
.ms2-kvs{display:flex;flex-direction:column;gap:3px;border-top:1px solid var(--dsw-alias-border-l1);padding-top:9px;}
.ms2-kv{display:flex;justify-content:space-between;gap:10px;font-size:12.5px;color:var(--dsw-alias-label-secondary);padding:3px 0;}
.ms2-kv code{font-family:ui-monospace,Consolas,monospace;color:var(--dsw-alias-label-primary);max-width:68%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-kv strong{color:var(--dsw-alias-label-primary);}
.ms2-detailActions{display:flex;gap:6px;flex-wrap:wrap;border-top:1px solid var(--dsw-alias-border-l1);padding-top:10px;}
.ms2-detailActions:empty{display:none;}
.ms2-row{display:flex;align-items:center;gap:8px;width:100%;padding:9px 11px;border:0;border-bottom:1px solid var(--dsw-alias-border-l1);background:transparent;color:inherit;text-align:left;cursor:pointer;}
.ms2-row:hover{background:var(--dsw-alias-bg-layer-2);}
.ms2-row.is-selected{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 8%,transparent);box-shadow:inset 2px 0 0 var(--dsw-alias-brand-primary);}
.ms2-rowMain{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1 1 auto;}
.ms2-rowTitle{font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-rowSub{font-family:ui-monospace,Consolas,monospace;font-size:11.5px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-rowSummary{font-size:10.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap;}
.ms2-rowIcon{width:28px;height:28px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);}
.ms2-list{flex:1 1 auto;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);overflow:auto;min-height:0;}
/* Split pages (list + editor/detail) need their own bounded height: the page
   scrolls, but each pane keeps scrolling internally so the two columns stay
   aligned instead of being stretched by the tallest content. */
.ms2-split,.ms2-library,.ms2-presetGrid,.ms2-codeSplit,.ms2-knowledge,.ms2-sourceSplit{display:flex;gap:14px;flex:0 0 auto;height:clamp(380px,60vh,1100px);min-height:0;}
.ms2-split .ms2-list,.ms2-split .ms2-editor,.ms2-codeSplit .ms2-list,.ms2-codeSplit .ms2-editor,.ms2-knowledgeNav,.ms2-knowledgeBody{height:100%;}
.ms2-split .ms2-list{flex:0 0 330px;}
.ms2-editor{flex:1 1 auto;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);padding:14px;}
/* The markdown body owns the leftover height so long documents scroll inside the
   editor pane instead of pushing the page (and the list) out of alignment. */
.ms2-designDocEditor{flex:1 1 auto;min-height:0;display:flex;}
.ms2-designDocEditor .ms2-field{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:6px;}
.ms2-designDocEditor textarea{flex:1 1 auto;min-height:220px;resize:vertical;}
.ms2-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:36px 18px;color:var(--dsw-alias-label-secondary);font-size:13px;text-align:center;min-height:140px;}
.ms2-emptyIcon{width:54px;height:54px;border-radius:16px;display:flex;align-items:center;justify-content:center;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);opacity:.8;}
.ms2-empty p{margin:0;max-width:40ch;}
.ms2-form{display:flex;flex-direction:column;gap:12px;}
.ms2-fields{display:grid;grid-template-columns:1fr 1fr;gap:9px 14px;}
.ms2-fields.ms2-inlineFields{grid-template-columns:repeat(4,minmax(0,1fr));}
.ms2-field{display:flex;flex-direction:column;gap:4px;min-width:0;}
.ms2-field.ms2-full{grid-column:1 / -1;}
.ms2-label{font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary);}
.ms2-inputRow{display:flex;gap:6px;align-items:center;}
.ms2-inputRow .ms2-input{flex:1;}
.ms2-imageBadge{width:32px;height:32px;flex:0 0 auto;border-radius:7px;border:1px solid var(--dsw-alias-border-l1);display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary);}
.ms2-check{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-primary);padding-top:16px;cursor:pointer;}
.ms2-actionsRow .ms2-check{padding-top:0;}
.ms2-check input{accent-color:var(--dsw-alias-brand-primary);}
.ms2-section{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:8px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 70%,transparent);}
.ms2-sectionTitle{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:var(--dsw-alias-label-secondary);}
.ms2-effectRow{display:grid;grid-template-columns:minmax(130px,1.4fr) 78px 78px 152px 32px;gap:6px;align-items:end;}
.ms2-effectField{display:flex;flex-direction:column;gap:3px;min-width:0;}
.ms2-effectField>span{font-size:11px;line-height:1.2;color:var(--dsw-alias-label-secondary);}
.ms2-effectField .ms2-input{width:100%;min-width:0;}
.ms2-inlineField{max-width:110px;}
.ms2-powerEffect{border-bottom:1px solid var(--dsw-alias-border-l1);padding:7px 0 8px;}
.ms2-powerEffect:last-of-type{border-bottom:0;}
.ms2-powerEffect .ms2-hint{margin:4px 0 0;}
.ms2-eventStage{border:1px solid var(--dsw-alias-border-l1);border-radius:9px;padding:9px;margin:8px 0;background:var(--dsw-alias-bg-layer-2);}
.ms2-eventStageHead{display:flex;align-items:center;gap:8px;margin-bottom:7px;}
.ms2-eventStageHead strong{font-size:13px;}
.ms2-eventStageHead code{font-size:11px;color:var(--dsw-alias-label-secondary);}
.ms2-eventStageHead .ms2-iconBtn{margin-left:auto;}
.ms2-eventOptions{border-top:1px dashed var(--dsw-alias-border-l1);margin-top:8px;padding-top:8px;}
.ms2-eventOptionRow{display:grid;grid-template-columns:130px 1fr 150px 1fr 30px;gap:6px;align-items:end;margin:6px 0;}
.ms2-eventOptionRow .ms2-textarea{min-height:48px;}
.ms2-eventBackground{display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;}
.ms2-eventBackground>*{flex:1 1 220px;}
.ms2-eventDetailStages{display:flex;flex-direction:column;gap:8px;margin-top:10px;}
.ms2-eventOptionRead{border-top:1px dashed var(--dsw-alias-border-l1);padding-top:5px;margin-top:5px;}
.ms2-enumFields{display:flex;flex-direction:column;gap:6px;margin:8px 0;}
.ms2-enumRow{display:grid;grid-template-columns:1fr 150px 30px;gap:6px;align-items:center;}
.ms2-enumRow .ms2-iconBtn{justify-self:start;}
.ms2-formActions{display:flex;justify-content:flex-end;gap:8px;border-top:1px solid var(--dsw-alias-border-l1);padding-top:12px;}
.ms2-card{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:14px;}
.ms2-card h3{font-size:16px;font-weight:600;margin:0 0 10px;display:flex;align-items:center;gap:6px;}
.ms2-cardTitle{display:flex;align-items:center;gap:7px;font-size:15px;font-weight:600;margin-bottom:2px;}
.ms2-overviewGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:12px;}
.ms2-hero{position:relative;display:flex;align-items:center;gap:18px;overflow:hidden;border:1px solid var(--dsw-alias-border-l1);border-radius:16px;padding:22px 24px;background:linear-gradient(120deg,color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-layer-1) 58%);min-height:168px;}
.ms2-heroGlow{position:absolute;right:-70px;top:-90px;width:280px;height:280px;border-radius:50%;background:radial-gradient(circle,color-mix(in srgb,var(--dsw-alias-brand-primary) 30%,transparent),transparent 65%);filter:blur(8px);}
.ms2-hero.has-bg{color:#fff;border-color:rgba(255,255,255,.18);}
.ms2-hero.has-bg .ms2-kicker{color:#d9d4ff;}
.ms2-hero.has-bg .ms2-heroText p{color:rgba(255,255,255,.82);}
.ms2-hero.has-bg .ms2-heroGlow{opacity:.55;}
.ms2-hero.has-bg .ms2-heroArt{display:none;}
.ms2-heroText{position:relative;z-index:1;display:flex;flex-direction:column;gap:7px;max-width:70%;}
.ms2-kicker{display:inline-flex;align-items:center;gap:6px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:var(--dsw-alias-brand-primary);font-weight:600;}
.ms2-hero h2{font-size:25px;line-height:1.2;margin:0;letter-spacing:.2px;}
.ms2-hero p{margin:0;font-size:14.5px;line-height:1.6;color:var(--dsw-alias-label-secondary);max-width:60ch;}
.ms2-heroMeta{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;}
.ms2-heroArt{position:absolute;right:26px;bottom:-6px;color:var(--dsw-alias-brand-primary);opacity:.16;z-index:0;}
.ms2-statGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;}
.ms2-statCard{display:flex;flex-direction:column;gap:2px;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);}
.ms2-statCard strong{font-size:24px;line-height:1.1;font-weight:680;}
.ms2-statIcon{width:28px;height:28px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:var(--dsw-alias-bg-layer-2);margin-bottom:4px;}
.ms2-statLabel{font-size:14px;font-weight:600;}
.ms2-statSub{font-size:13px;color:var(--dsw-alias-label-secondary);}
.ms2-quick{grid-column:span 2;}
.ms2-quickSub{font-size:12px;margin:12px 0 5px;color:var(--dsw-alias-label-primary);}
.ms2-docLink{display:flex;align-items:center;gap:7px;width:100%;text-align:left;border:0;border-bottom:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-primary);font-size:12.5px;padding:7px 2px;cursor:pointer;text-decoration:underline;text-decoration-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,transparent);text-underline-offset:3px;}
.ms2-docLink:hover{background:var(--dsw-alias-bg-layer-2);}
.ms2-docPreview{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:10px;background:var(--dsw-alias-bg-base);max-height:340px;overflow:auto;margin-top:6px;}
.ms2-editor .ms2-docPreview{flex:1 1 auto;max-height:none;min-height:240px;}
.ms2-pre{font-family:ui-monospace,Consolas,monospace;font-size:11.5px;line-height:1.55;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:11px;overflow:auto;white-space:pre-wrap;}
.ms2-notice,.ms2-errorBar,.ms2-report{display:flex;align-items:center;gap:6px;padding:6px 18px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);font-size:11.5px;color:var(--dsw-alias-label-secondary);flex:0 0 auto;flex-wrap:wrap;}
.ms2-notice{color:var(--dsw-alias-state-success-primary);}
.ms2-errorBar{color:var(--dsw-alias-state-error-primary);}
.ms2-report details{width:100%;}
.ms2-report details pre{margin-top:6px;}
.ms2-confirm{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:10px 18px;border-bottom:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 7%,var(--dsw-alias-bg-layer-1));flex:0 0 auto;}
.ms2-confirm strong{font-size:12.5px;}
.ms2-confirm p{margin:2px 0 0;}
.ms2-onboarding{flex:1;display:flex;align-items:center;justify-content:center;padding:24px;overflow:auto;}
.ms2-welcome{max-width:620px;width:100%;padding:34px;border:1px solid var(--dsw-alias-border-l1);border-radius:18px;background:linear-gradient(145deg,var(--dsw-alias-bg-layer-1),color-mix(in srgb,var(--dsw-alias-brand-primary) 5%,var(--dsw-alias-bg-layer-1)));display:flex;flex-direction:column;gap:10px;box-shadow:0 20px 50px rgba(0,0,0,.14);}
.ms2-welcomeArt{width:100px;height:100px;border-radius:26px;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#7c6cff,#4aa8ff);color:#fff;box-shadow:0 14px 30px color-mix(in srgb,#7c6cff 35%,transparent);margin-bottom:4px;}
.ms2-welcome h2{font-size:22px;margin:0;}
.ms2-welcome p{font-size:13px;line-height:1.7;color:var(--dsw-alias-label-secondary);margin:0;}
.ms2-manual{display:flex;gap:7px;margin-top:8px;}
.ms2-manual .ms2-input{flex:1;}
.ms2-presetGrid{display:flex;gap:14px;flex:1 1 auto;min-height:0;}
.ms2-presetMain{flex:1 1 auto;min-width:0;overflow:auto;padding-right:4px;}
.ms2-presetSide{flex:0 0 320px;display:flex;flex-direction:column;gap:10px;overflow:auto;}
.ms2-liveCard{position:relative;border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1);overflow:hidden;box-shadow:0 10px 24px rgba(0,0,0,.12);}
.ms2-liveArt{position:relative;aspect-ratio:250/190;background:linear-gradient(135deg,var(--dsw-alias-bg-layer-2),var(--dsw-alias-bg-base));display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary);overflow:hidden;}
.ms2-liveArt.square{aspect-ratio:1;max-height:210px;}
.ms2-liveArt.tall{aspect-ratio:4/3;}
.ms2-liveArt img{width:100%;height:100%;object-fit:cover;}
.ms2-liveBody{display:flex;flex-direction:column;gap:5px;padding:12px;}
.ms2-liveBody strong{font-size:15px;}
.ms2-liveText{font-size:12px;line-height:1.65;color:var(--dsw-alias-label-secondary);margin:4px 0;white-space:pre-wrap;min-height:44px;}
.ms2-liveFlavor{font-size:11px;font-style:italic;color:var(--dsw-alias-label-secondary);opacity:.85;margin:0;}
.ms2-liveHint{font-size:10px;color:var(--dsw-alias-label-secondary);opacity:.65;text-transform:uppercase;letter-spacing:.08em;}
.ms2-presetNote{line-height:1.65;}
.ms2-tag{display:inline-flex;align-items:center;font-size:10px;padding:1px 7px;border-radius:999px;background:#247a4e;color:#fff;border:1px solid rgba(255,255,255,.18);}
.ms2-tag.warn{background:#9a6112;color:#fff;border-color:rgba(255,255,255,.18);}
.ms2-details{border:1px solid var(--dsw-alias-border-l1);border-radius:9px;padding:9px 11px;background:var(--dsw-alias-bg-layer-2);}
.ms2-details summary{cursor:pointer;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary);}
.ms2-details .ms2-kvs{border-top:0;padding-top:6px;}
.ms2-details .ms2-kv code{max-width:45%;}
.ms2-artPreview{display:flex;flex-direction:column;gap:4px;padding:7px;border:1px dashed var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);}
.ms2-artPreview img{max-width:100%;max-height:150px;border-radius:6px;object-fit:contain;align-self:center;}
.ms2-artPreview>span{font-size:10.5px;color:var(--dsw-alias-label-secondary);font-family:ui-monospace,Consolas,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-artPath{opacity:.75;}
.ms2-powerTile{display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:11px;background:var(--dsw-alias-bg-layer-1);color:inherit;text-align:left;cursor:pointer;}
.ms2-powerTile:hover{border-color:var(--dsw-alias-border-l2);}
.ms2-powerTile.is-selected{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,transparent);}
.ms2-powerIcon{width:46px;height:46px;border-radius:11px;background:var(--dsw-alias-bg-layer-2);display:flex;align-items:center;justify-content:center;overflow:hidden;flex:0 0 auto;}
.ms2-powerIcon img{width:100%;height:100%;object-fit:cover;}
.ms2-powerBody{display:flex;flex-direction:column;gap:3px;min-width:0;}
.ms2-powerBody strong{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-relicGrid{flex:1 1 auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px;overflow:auto;align-content:start;padding:2px 4px 12px 2px;min-height:0;}
.ms2-relicTile{display:flex;align-items:center;gap:10px;padding:11px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:11px;background:var(--dsw-alias-bg-layer-1);color:inherit;text-align:left;cursor:pointer;border-left:3px solid var(--rarity-color,var(--dsw-alias-border-l2));}
.ms2-relicTile:hover{border-color:var(--dsw-alias-border-l2);}
.ms2-relicTile.is-selected{box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,transparent);}
.ms2-relicTile[data-rarity="Common"]{--rarity-color:#8b98a8;}
.ms2-relicTile[data-rarity="Uncommon"]{--rarity-color:#49b6ff;}
.ms2-relicTile[data-rarity="Rare"]{--rarity-color:#f2b84b;}
.ms2-relicTile[data-rarity="Boss"]{--rarity-color:#e06666;}
.ms2-relicTile[data-rarity="Ancient"]{--rarity-color:#c084fc;}
.ms2-relicIcon{width:42px;height:42px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);display:flex;align-items:center;justify-content:center;overflow:hidden;flex:0 0 auto;}
.ms2-relicIcon img{width:100%;height:100%;object-fit:cover;}
.ms2-relicBody{display:flex;flex-direction:column;gap:3px;min-width:0;}
.ms2-relicBody strong{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-charGrid{display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:start;}
.ms2-charCard{display:flex;flex-direction:column;gap:10px;}
.ms2-charBody{display:flex;gap:14px;align-items:flex-start;}
.ms2-charPortrait{width:92px;height:92px;flex:0 0 auto;border-radius:14px;overflow:hidden;background:var(--dsw-alias-bg-layer-2);display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary);}
.ms2-charPortrait img{width:100%;height:100%;object-fit:cover;}
.ms2-charInfo{display:flex;flex-direction:column;gap:3px;min-width:0;}
.ms2-charInfo h3{font-size:16px;margin:0;}
.ms2-charInfo code{font-size:11px;color:var(--dsw-alias-label-secondary);}
.ms2-charInfo p{font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary);margin:2px 0 5px;}
.ms2-warnBanner{display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:10px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 12%,transparent);color:var(--dsw-alias-state-error-primary,#e5484d);font-size:13px;font-weight:600;}
.ms2-poolList{display:flex;flex-direction:column;gap:6px;margin-top:10px;}
.ms2-poolRow{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);flex-wrap:wrap;}
.ms2-poolMain{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap;}
.ms2-charHero{position:relative;display:flex;gap:22px;align-items:center;padding:24px;border:1px solid var(--dsw-alias-border-l1);border-radius:18px;overflow:hidden;flex:0 0 auto;min-height:188px;background:linear-gradient(120deg,color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-layer-1) 62%);box-shadow:0 12px 30px rgba(0,0,0,.12);}
.ms2-charHeroGlow{position:absolute;right:-40px;top:-80px;width:260px;height:260px;border-radius:50%;background:radial-gradient(circle,color-mix(in srgb,var(--dsw-alias-brand-primary) 28%,transparent),transparent 65%);filter:blur(6px);pointer-events:none;}
.ms2-charHeroPortrait{position:relative;z-index:1;width:140px;height:140px;flex:0 0 auto;border-radius:22px;overflow:hidden;background:linear-gradient(145deg,var(--dsw-alias-bg-layer-2),var(--dsw-alias-bg-base));border:1px solid var(--dsw-alias-border-l2);display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary);box-shadow:0 10px 24px rgba(0,0,0,.24);}
.ms2-charHeroPortrait img{width:100%;height:100%;object-fit:cover;}
.ms2-charHeroBody{position:relative;z-index:1;display:flex;flex-direction:column;gap:5px;min-width:0;flex:1 1 auto;}
.ms2-charHeroBody h2{font-size:28px;line-height:1.15;margin:0;letter-spacing:.2px;}
.ms2-charClass{font-family:ui-monospace,Consolas,monospace;font-size:11.5px;color:var(--dsw-alias-label-secondary);}
.ms2-charDesc{font-size:14px;line-height:1.7;color:var(--dsw-alias-label-secondary);margin:4px 0;max-width:72ch;}
.ms2-charStats{display:flex;gap:8px;flex-wrap:wrap;margin:4px 0;}
.ms2-charStat{display:flex;flex-direction:column;gap:1px;min-width:82px;padding:6px 10px;border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 70%,transparent);border:1px solid var(--dsw-alias-border-l1);}
.ms2-charStat span{font-size:11.5px;color:var(--dsw-alias-label-secondary);}
.ms2-charStat strong{font-size:17px;font-weight:680;}
.ms2-charDetails{display:flex;flex-direction:column;gap:12px;}
.ms2-charDetailGrid{display:grid;grid-template-columns:1fr 1fr;gap:2px 18px;}
.ms2-charCollections{display:flex;flex-direction:column;gap:10px;border-top:1px solid var(--dsw-alias-border-l1);padding-top:10px;}
.ms2-charCollections>div{display:flex;flex-direction:column;gap:5px;}
.ms2-charEmpty{display:flex;flex-direction:column;align-items:center;gap:8px;padding:28px;text-align:center;}
.ms2-charEmpty h3{margin:0;font-size:15px;}
.ms2-charPreset{display:flex;flex-direction:column;gap:8px;}
.ms2-colorChip{width:24px;height:16px;border-radius:4px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);}
.ms2-designDocs{border:1px solid var(--dsw-alias-border-l1);border-radius:11px;padding:10px 12px;background:var(--dsw-alias-bg-layer-1);flex:0 0 auto;display:flex;flex-direction:column;gap:7px;}
.ms2-designDocsHead{display:flex;align-items:center;gap:10px;flex-wrap:wrap;}
.ms2-designDocsHead strong{display:flex;align-items:center;gap:6px;font-size:12px;}
.ms2-designDocsHead .ms2-hint{margin:0;flex:1 1 auto;min-width:0;}
.ms2-docChips{display:flex;gap:6px;flex-wrap:wrap;max-height:min(28vh,220px);overflow:auto;padding-right:2px;}
.ms2-docChip{display:flex;align-items:center;gap:7px;padding:5px 7px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);}
.ms2-docChipMain{display:flex;align-items:center;gap:5px;font-size:12.5px;color:var(--dsw-alias-label-primary);min-width:0;}
.ms2-docChipMain span{max-width:min(220px,32vw);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-docChipMain small{color:var(--dsw-alias-label-secondary);font-size:10px;}
.ms2-docChipActions{display:flex;gap:4px;}
.ms2-externalDoc{display:flex;align-items:center;gap:7px;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l1);}
.ms2-externalDoc .ms2-input{flex:1;min-width:180px;}
.ms2-externalDoc .ms2-icon{color:var(--dsw-alias-label-secondary);}
.ms2-noticeInline{font-size:11.5px;color:var(--dsw-alias-state-success-primary);margin:0;}
.ms2-concept{display:flex;flex-direction:column;gap:10px;}
.ms2-conceptBody{display:flex;flex-direction:column;gap:10px;}
.ms2-conceptHead{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0;}
.ms2-conceptSummary{margin:0;font-size:12.5px;line-height:1.6;color:var(--dsw-alias-label-primary);}
.ms2-conceptPillars{display:grid;gap:8px;}
.ms2-conceptPillar{padding:8px 10px;border-radius:8px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);}
.ms2-conceptPillar strong{display:block;font-size:12.5px;margin-bottom:2px;}
.ms2-conceptPillar span{font-size:12px;color:var(--dsw-alias-label-secondary);}
.ms2-conceptList{margin:0;padding-left:18px;display:grid;gap:4px;font-size:12px;color:var(--dsw-alias-label-secondary);}
.ms2-pill.warn{background:color-mix(in srgb,#ffb454 16%,var(--dsw-alias-bg-base));border-color:color-mix(in srgb,#ffb454 45%,transparent);color:#ffcd87;}
.ms2-generate{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;}
.ms2-generateMsg{font-size:11px;color:var(--dsw-alias-state-success-primary);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-savedList{display:flex;flex-direction:column;gap:8px;}
.ms2-savedRow{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);flex-wrap:wrap;}
.ms2-savedMain{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;}
.ms2-savedMain strong{font-size:13px;}
.ms2-savedMain code{font-size:11px;color:var(--dsw-alias-label-secondary);}
.ms2-savedActions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
.ms2-parsePanel{flex:0 0 auto;max-height:42vh;overflow:auto;display:flex;flex-direction:column;gap:9px;}
.ms2-parsePanel .ms2-cardTitle{justify-content:flex-start;gap:8px;flex-wrap:wrap;}
.ms2-parseList{display:flex;flex-direction:column;gap:5px;}
.ms2-parseRow{display:flex;align-items:flex-start;gap:9px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);cursor:pointer;}
.ms2-parseRow.is-selected{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 55%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 8%,var(--dsw-alias-bg-base));}
.ms2-parseRow input{margin-top:3px;}
.ms2-parseMain{min-width:0;flex:1;display:flex;flex-direction:column;gap:3px;}
.ms2-parseHead{display:flex;align-items:center;gap:7px;flex-wrap:wrap;}
.ms2-parseHead code{font-family:ui-monospace,Consolas,monospace;font-size:11.5px;color:var(--dsw-alias-label-secondary);}
.ms2-parseHead .ms2-kindBadge{font-size:10.5px;}
.ms2-parseRow .ms2-hint{margin:0;}
.ms2-parseWarnings{display:flex;flex-direction:column;gap:2px;font-size:11.5px;color:var(--dsw-alias-state-warning-primary,var(--dsw-alias-label-secondary));}
.ms2-parseWarnings .level-error{color:var(--dsw-alias-state-error-primary);}
.ms2-parseGeneration{border-top:1px solid var(--dsw-alias-border-l1);padding-top:8px;display:flex;flex-direction:column;gap:6px;}
.ms2-parseGeneration .ms2-pre{max-height:180px;overflow:auto;margin:0;}
.ms2-docTools{display:flex;gap:6px;justify-content:flex-end;}
.ms2-knowledge{display:flex;gap:14px;flex:1 1 auto;min-height:0;}
.ms2-knowledgeNav{flex:0 0 230px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);padding:12px 10px;overflow:auto;}
.ms2-knowledgeGroup{display:flex;flex-direction:column;gap:2px;margin-bottom:12px;}
.ms2-knowledgeItem{display:flex;align-items:center;gap:8px;padding:7px 9px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;text-align:left;cursor:pointer;}
.ms2-knowledgeItem:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);}
.ms2-knowledgeItem.is-active{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 18%,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-primary);font-weight:600;}
.ms2-knowledgeItem.is-active .ms2-icon{color:var(--dsw-alias-brand-primary);}
.ms2-knowledgeBody{flex:1 1 auto;min-width:0;overflow:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);padding:20px 24px;}
.ms2-md{font-size:14px;line-height:1.8;color:var(--dsw-alias-label-primary);max-width:900px;}
.ms2-md h1{font-size:24px;margin:6px 0 14px;line-height:1.3;}
.ms2-md h2{font-size:18px;margin:24px 0 9px;padding-bottom:5px;border-bottom:1px solid var(--dsw-alias-border-l1);}
.ms2-md h3{font-size:15px;margin:18px 0 6px;}
.ms2-md p{margin:6px 0;}
.ms2-mdList{margin:6px 0;padding-left:20px;}
.ms2-mdList li{margin:3px 0;}
.ms2-md .ms2-gap{height:7px;}
.ms2-md a{color:var(--dsw-alias-brand-primary);}
.ms2-md code{font-family:ui-monospace,Consolas,monospace;font-size:12px;background:var(--dsw-alias-bg-layer-2);padding:1px 5px;border-radius:4px;}
.ms2-md pre code{background:transparent;padding:0;}
.ms2-quote{margin:8px 0;padding:6px 12px;border-left:3px solid var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);border-radius:0 6px 6px 0;}
.ms2-tableWrap{overflow:auto;margin:10px 0;}
.ms2-table{border-collapse:collapse;width:100%;font-size:12px;}
.ms2-table th,.ms2-table td{border:1px solid var(--dsw-alias-border-l1);padding:6px 9px;text-align:left;}
.ms2-table th{background:var(--dsw-alias-bg-layer-2);font-weight:600;}
.ms2-codeSplit{display:flex;gap:14px;flex:1 1 auto;min-height:0;}
.ms2-console{display:flex;flex-direction:column;gap:0;overflow:auto;min-height:0;padding:0;border:1px solid #2b3038;border-radius:10px;background:#0c0f13;font-family:ui-monospace,Consolas,"Cascadia Mono",monospace;font-size:12px;line-height:1.6;color:#c9d1d9;}
.ms2-termBar{display:flex;align-items:center;gap:10px;padding:7px 12px;background:#161b22;border-bottom:1px solid #2b3038;position:sticky;top:0;z-index:1;}
.ms2-termDots{display:flex;gap:5px;}
.ms2-termDots i{width:9px;height:9px;border-radius:50%;background:#3d444d;}
.ms2-termDots i:nth-child(1){background:#ff5f57;}
.ms2-termDots i:nth-child(2){background:#febc2e;}
.ms2-termDots i:nth-child(3){background:#28c840;}
.ms2-termTitle{color:#8b949e;font-size:11.5px;letter-spacing:.02em;}
.ms2-termMeta{margin-left:auto;color:#6e7681;font-size:11px;}
.ms2-termLine{display:flex;align-items:baseline;gap:8px;padding:3px 12px;border-bottom:1px solid #161b22;}
.ms2-termLine.muted{color:#6e7681;}
.ms2-termLine.level-error{background:rgba(229,72,77,.10);color:#ffb4b4;}
.ms2-termPrompt{color:#3fb950;flex:0 0 auto;font-weight:700;}
.ms2-termLine.level-error .ms2-termPrompt{color:#f85149;}
.ms2-termTime{color:#6e7681;flex:0 0 auto;}
.ms2-termLevel{flex:0 0 auto;color:#8b949e;text-transform:uppercase;font-size:10.5px;}
.ms2-termAction{color:#58a6ff;flex:0 0 auto;}
.ms2-termText{flex:1 1 auto;min-width:0;overflow-wrap:anywhere;}
.ms2-termDetail{margin:2px 0 2px 26px;padding:6px 10px;border-left:2px solid #30363d;background:#11151b;color:#9da7b3;white-space:pre-wrap;overflow-wrap:anywhere;font-size:11.5px;}
.ms2-termCaret{color:#3fb950;animation:ms2blink 1.1s step-end infinite;}
@keyframes ms2blink{0%,100%{opacity:1}50%{opacity:0}}
.ms2-compile{margin-top:12px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l1);}
.ms2-consoleRow{border:1px solid var(--dsw-alias-border-l1);border-left:3px solid var(--dsw-alias-state-success-primary);border-radius:9px;background:var(--dsw-alias-bg-layer-1);padding:9px 11px;}
.ms2-consoleRow.level-error{border-left-color:var(--dsw-alias-state-error-primary);}
.ms2-consoleMeta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.ms2-consoleMeta strong{font-size:13.5px;}
.ms2-consoleMeta time{margin-left:auto;font-size:12px;color:var(--dsw-alias-label-secondary);}
.ms2-consoleLevel{font-size:11px;padding:1px 7px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 18%,transparent);color:var(--dsw-alias-state-success-primary);}
.ms2-consoleLevel.level-error{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 18%,transparent);color:var(--dsw-alias-state-error-primary);}
.ms2-consoleSummary{margin:5px 0 0;font-size:13px;line-height:1.5;}
.ms2-consoleDetail{margin:6px 0 0;padding:7px 8px;border-radius:6px;background:var(--dsw-alias-bg-base);font-family:ui-monospace,Consolas,monospace;font-size:11.5px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary);}
.ms2-codeSplit .ms2-list{flex:0 0 340px;}
.ms2-codeRow{display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;border:0;border-bottom:1px solid var(--dsw-alias-border-l1);background:transparent;color:inherit;text-align:left;cursor:pointer;}
.ms2-codeRow:hover{background:var(--dsw-alias-bg-layer-2);}
.ms2-codeRow.is-selected{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 8%,transparent);box-shadow:inset 2px 0 0 var(--dsw-alias-brand-primary);}
.ms2-codeName{font-family:ui-monospace,Consolas,monospace;font-size:13px;flex:0 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-codeFile{font-size:11.5px;color:var(--dsw-alias-label-secondary);margin-left:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-kindBadge{font-size:9.5px;padding:1px 6px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);white-space:nowrap;}
.ms2-kindBadge.kind-manager,.ms2-kindBadge.kind-singleton,.ms2-kindBadge.kind-eventManager{color:var(--dsw-alias-brand-primary);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 40%,transparent);}
.ms2-moreGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;}
.ms2-moreCard{display:flex;flex-direction:column;align-items:flex-start;gap:7px;}
.ms2-moreIcon{width:42px;height:42px;border-radius:12px;display:flex;align-items:center;justify-content:center;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary);}
.ms2-pageTitle h2{display:flex;align-items:center;gap:10px;}
.ms2-pageTitle h2:after{content:"";width:34px;height:3px;border-radius:999px;background:linear-gradient(90deg,#8d7bff,#45b7d1,#f2b84b);}
.ms2-detailPane{flex-basis:430px;}
.ms2-overviewGrid{grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;}
.ms2-overviewGrid .ms2-card{padding:16px 18px;}
.ms2-overviewGrid .ms2-kv{font-size:14px;}
.ms2-overviewGrid .ms2-card h3{font-size:16px;margin-bottom:12px;}
.ms2-overviewGrid .ms2-hint{font-size:13.5px;}
.ms2-overview .ms2-hint{font-size:13.5px;}
.ms2-overview .ms2-kv{font-size:14px;}
.ms2-overview .ms2-pill,.ms2-overview .ms2-heroMeta .ms2-pill{font-size:13px;}
.ms2-overview .ms2-btn{font-size:13px;}
.ms2-overview .ms2-modList .ms2-kv code{font-size:13.5px;}
.ms2-overview .ms2-statSub{font-size:13px;}
@media (max-width:1350px){.ms2-overviewGrid{grid-template-columns:repeat(2,minmax(0,1fr));}}
@media (max-width:900px){.ms2-overviewGrid{grid-template-columns:1fr;}}
.ms2-statCard{border-top:2px solid var(--stat-color,var(--dsw-alias-border-l1));background:linear-gradient(180deg,color-mix(in srgb,var(--stat-color,transparent) 10%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-layer-1) 62%);}
.ms2-modList .ms2-kv{flex-direction:column;align-items:flex-start;gap:2px;padding:5px 0;border-bottom:1px dashed color-mix(in srgb,var(--dsw-alias-border-l1) 70%,transparent);}
.ms2-modList .ms2-kv:last-of-type{border-bottom:0;}
.ms2-modList .ms2-kv code{max-width:100%;text-align:left;white-space:normal;overflow-wrap:anywhere;color:#9ad4ff;font-size:11.5px;line-height:1.5;}
.ms2-kv code{white-space:normal;overflow-wrap:anywhere;text-align:right;}
.ms2-pill.cost{color:#ffd479;border-color:color-mix(in srgb,#ffd479 45%,transparent);background:color-mix(in srgb,#ffd479 12%,var(--dsw-alias-bg-base));font-weight:650;}
.ms2-pill.rarity{color:#9ad4ff;border-color:color-mix(in srgb,#9ad4ff 38%,transparent);background:color-mix(in srgb,#9ad4ff 10%,var(--dsw-alias-bg-base));}
.ms2-pill.type-Attack{color:#ff9a9a;border-color:color-mix(in srgb,#ff9a9a 40%,transparent);}
.ms2-pill.type-Skill{color:#7fd4e8;border-color:color-mix(in srgb,#7fd4e8 40%,transparent);}
.ms2-pill.type-Power{color:#8fe0ac;border-color:color-mix(in srgb,#8fe0ac 40%,transparent);}
.ms2-statPill.tone-damage{color:#ff9a9a;border-color:color-mix(in srgb,#ff9a9a 35%,var(--dsw-alias-border-l1));}
.ms2-statPill.tone-block{color:#8fc7ff;border-color:color-mix(in srgb,#8fc7ff 35%,var(--dsw-alias-border-l1));}
.ms2-statPill.tone-draw{color:#8fe0ac;border-color:color-mix(in srgb,#8fe0ac 35%,var(--dsw-alias-border-l1));}
.ms2-statPill.tone-energy{color:#ffd479;border-color:color-mix(in srgb,#ffd479 35%,var(--dsw-alias-border-l1));}
.ms2-statPill.tone-upgrade{color:#c9a2ff;border-color:color-mix(in srgb,#c9a2ff 35%,var(--dsw-alias-border-l1));}
.ms2-grid.cards.view-small{grid-template-columns:repeat(auto-fill,minmax(148px,1fr));gap:10px;}
.ms2-grid.cards.view-medium{grid-template-columns:repeat(auto-fill,minmax(206px,1fr));gap:13px;}
.ms2-grid.cards.view-large{grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:16px;}
.ms2-gameDescription{text-align:center;display:flex;flex-direction:column;justify-content:center;gap:1px;font-size:12.4px;line-height:1.5;}
.ms2-gameDescription .ms2-rich{display:inline;}
.ms2-gameBody{display:block;}
.ms2-gameKeywordLine{display:block;font-weight:700;letter-spacing:.02em;opacity:.96;}
.ms2-gameKeywordLine.is-prefix{color:#ffd479;}
.ms2-gameKeywordLine.is-suffix{color:#ff9a9a;}
.ms2-gameCard.is-medium .ms2-gameDescription{font-size:12.8px;line-height:1.56;}
.ms2-gameCard.is-large .ms2-gameDescription{font-size:13.6px;line-height:1.58;}
.ms2-gameCard.is-small .ms2-gameDescription{font-size:10.6px;line-height:1.45;}
.ms2-gameCard.is-large .ms2-gameBanner span{font-size:18px;}
.ms2-gameCard.is-large .ms2-gameTypeTag{font-size:12.5px;min-width:58px;}
.ms2-gameCard.is-large .ms2-gameCost{min-width:34px;height:34px;font-size:17px;}
.ms2-gameCard[data-rarity="Rare"] .ms2-gameBanner{background:linear-gradient(180deg,#fff2c8 0%,#e6c064 45%,#b98b2c 55%,#f2d488 100%);}
.ms2-gameCard[data-rarity="Uncommon"] .ms2-gameBanner{background:linear-gradient(180deg,#dff2ff 0%,#9fd8ff 45%,#5c9fcc 55%,#bfe4ff 100%);}
.ms2-gameCard[data-rarity="Ancient"] .ms2-gameBanner{background:linear-gradient(180deg,#fff3c4 0%,#e0b04a 45%,#8f6518 55%,#f7df9c 100%);}
.ms2-gameCard[data-rarity="Event"] .ms2-gameBanner{background:linear-gradient(180deg,#dcfffb 0%,#8fe8dd 45%,#3c9a90 55%,#c8fff8 100%);}
.ms2-gameCard[data-rarity="Token"] .ms2-gameBanner{background:linear-gradient(180deg,#e8ffe9 0%,#a8e0b8 45%,#5e9a70 55%,#d8f5df 100%);}
.ms2-gameCard[data-rarity="Status"] .ms2-gameBanner{background:linear-gradient(180deg,#f0efe8 0%,#c9c6b8 45%,#898574 55%,#e4e1d6 100%);}
.ms2-gameCard[data-rarity="Curse"] .ms2-gameBanner{background:linear-gradient(180deg,#f2e4ff 0%,#c79aee 45%,#7442a2 55%,#e5ccff 100%);}
.ms2-gameCard[data-rarity="Quest"] .ms2-gameBanner{background:linear-gradient(180deg,#fff8d8 0%,#f0d36a 45%,#a88424 55%,#ffec9e 100%);}
.ms2-rt-cyan{color:#2aa8b8;font-weight:650;}
.ms2-rt-aqua{color:#1f9e8f;font-weight:650;}
.ms2-rt-pink{color:#d4589a;font-weight:650;}
.ms2-rt-orange{color:#c97a1f;font-weight:650;}
.ms2-rt-diffup{color:#2f8f5b;font-weight:700;text-decoration:none;}
.ms2-rt-diffdown{color:#b87512;font-weight:700;text-decoration:none;}
.ms2-gameDescription .ms2-rt-diffup{color:#9cf5b4;background:rgba(48,140,80,.18);border-radius:3px;}
.ms2-gameDescription .ms2-rt-diffdown{color:#ffd27a;background:rgba(160,100,20,.18);border-radius:3px;}
.ms2-gameDescription .ms2-rt-gold{color:#f5c451;}
.ms2-gameDescription .ms2-rt-red{color:#ff9a9a;}
.ms2-gameDescription .ms2-rt-blue{color:#8fc7ff;}
.ms2-gameDescription .ms2-rt-purple{color:#c9a2ff;}
.ms2-gameDescription .ms2-rt-green{color:#8fe0ac;}
.ms2-gameDescription .ms2-rt-aqua{color:#8ff0e2;}
.ms2-gameDescription .ms2-rt-pink{color:#ffa8d8;}
.ms2-gameDescription .ms2-rt-orange{color:#ffc078;}
.ms2-diffLegend{display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--dsw-alias-label-secondary);margin-left:auto;}
.ms2-diffArrow{opacity:.55;}
.ms2-keyword{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;padding:2px 9px;border-radius:999px;border:1px solid;background:var(--dsw-alias-bg-layer-2);white-space:nowrap;}
.ms2-keyword.is-before{color:#ffd479;border-color:color-mix(in srgb,#ffd479 45%,transparent);background:color-mix(in srgb,#ffd479 10%,var(--dsw-alias-bg-base));}
.ms2-keyword.is-after{color:#ff9a9a;border-color:color-mix(in srgb,#ff9a9a 45%,transparent);background:color-mix(in srgb,#ff9a9a 10%,var(--dsw-alias-bg-base));}
.ms2-keyword.is-up{color:#9cf5b4;border-color:color-mix(in srgb,#6ee79a 55%,transparent);}
.ms2-keyword.is-down{color:#ffd27a;border-color:color-mix(in srgb,#ffb84d 55%,transparent);}
.ms2-keyword.is-added{color:#9cf5b4;border-color:color-mix(in srgb,#6ee79a 45%,transparent);}
.ms2-keyword.is-removed{color:#ff9a9a;border-color:color-mix(in srgb,#ff9a9a 45%,transparent);}
.ms2-keywordRemove{border:0;background:transparent;color:inherit;opacity:.65;cursor:pointer;display:inline-flex;padding:0;}
.ms2-keywordRemove:hover{opacity:1;}
.ms2-keywordSections{display:flex;flex-direction:column;gap:6px;border-top:1px dashed var(--dsw-alias-border-l1);border-bottom:1px dashed var(--dsw-alias-border-l1);padding:8px 0;}
.ms2-keywordSection{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.ms2-keywordSectionLabel{font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--dsw-alias-label-secondary);min-width:64px;}
.ms2-keywordGroup{display:flex;flex-direction:column;gap:5px;border:1px dashed var(--dsw-alias-border-l1);border-radius:9px;padding:8px 10px;}
.ms2-keywordGroupHead{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;}
.ms2-keywordGroupTitle{font-size:11.5px;font-weight:650;}
.ms2-keywordGroupTitle.is-base{color:#ffd479;}
.ms2-keywordGroupTitle.is-added{color:#9cf5b4;}
.ms2-keywordGroupTitle.is-removed{color:#ff9a9a;}
.ms2-keywordChips{display:flex;align-items:center;gap:5px;flex-wrap:wrap;}
.ms2-keywordPicker{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:7px;max-height:52vh;overflow:auto;padding:2px;}
.ms2-keywordPick{display:flex;align-items:center;gap:7px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);cursor:pointer;text-align:left;}
.ms2-keywordPick:hover{border-color:var(--dsw-alias-brand-primary);}
.ms2-keywordPick.is-selected{border-color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,var(--dsw-alias-bg-layer-1));}
.ms2-keywordPickDot{width:8px;height:8px;border-radius:50%;background:#ffd479;flex:0 0 auto;}
.ms2-keywordPickDot.is-after{background:#ff9a9a;}
.ms2-keywordPickLabel{font-size:12.5px;font-weight:600;}
.ms2-keywordPick small{font-size:10px;color:var(--dsw-alias-label-secondary);margin-left:auto;font-family:ui-monospace,Consolas,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:110px;}
.ms2-varRow{display:grid;grid-template-columns:minmax(150px,1.3fr) minmax(120px,1fr) 90px 90px 32px;gap:6px;align-items:center;}
.ms2-varList{display:flex;flex-wrap:wrap;gap:5px;}
.ms2-varPill{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;padding:2px 8px;border-radius:7px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);}
.ms2-varPill strong{color:#9ad4ff;}
.ms2-inlineNumber{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary);}
.ms2-inlineNumber .ms2-input{width:74px;}
.ms2-viewSwitch button{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;}
.ms2-cardList{flex:1 1 auto;display:flex;flex-direction:column;gap:8px;overflow:auto;min-height:0;padding:2px 4px 12px 2px;}
.ms2-cardListRow{display:flex;align-items:center;gap:12px;text-align:left;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:11px;background:var(--dsw-alias-bg-layer-1);color:inherit;cursor:pointer;border-left:3px solid var(--rarity-color,#8b98a8);}
.ms2-cardListRow:hover{border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);}
.ms2-cardListRow.is-selected{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-brand-primary) 40%,transparent);}
.ms2-cardListRow[data-rarity="Rare"]{--rarity-color:#f2b84b;}
.ms2-cardListArt{width:72px;height:52px;flex:0 0 auto;border-radius:8px;overflow:hidden;background:var(--dsw-alias-bg-layer-2);display:flex;align-items:center;justify-content:center;font-size:24px;font-weight:700;color:var(--dsw-alias-label-secondary);}
.ms2-cardListArt img{width:100%;height:100%;object-fit:cover;}
.ms2-cardListMain{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:3px;}
.ms2-cardListTop{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
.ms2-cardListTop strong{font-size:14px;}
.ms2-cardListKeywords{display:flex;gap:4px;flex-wrap:wrap;margin-left:auto;}
.ms2-cardListDesc{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;white-space:pre-wrap;}
.ms2-keywordPage{flex:1 1 auto;display:flex;flex-direction:column;gap:9px;min-height:0;}
.ms2-keywordLibrary{flex:1 1 auto;min-height:0;}
.ms2-keywordList{flex:0 0 390px;display:flex;flex-direction:column;overflow:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);}
.ms2-keywordRow{display:flex;align-items:center;gap:8px;width:100%;padding:9px 10px;border:0;border-bottom:1px solid var(--dsw-alias-border-l1);background:transparent;color:inherit;text-align:left;cursor:pointer;}
.ms2-keywordRow:hover{background:var(--dsw-alias-bg-layer-2);}
.ms2-keywordRow.is-selected{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,transparent);box-shadow:inset 2px 0 0 var(--dsw-alias-brand-primary);}
.ms2-keywordRowBar{width:3px;height:26px;border-radius:999px;background:#ffd479;flex:0 0 auto;}
.ms2-keywordRowBar.is-after{background:#ff9a9a;}
.ms2-keywordRowMain{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1 1 auto;}
.ms2-keywordRowMain strong{font-size:13px;}
.ms2-keywordRowSub{font-size:10.5px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-keywordDetail .ms2-desc{font-size:13.5px;}
.ms2-library.no-detail .ms2-detailPane{display:none;}
.ms2-library.no-detail .ms2-grid,.ms2-library.no-detail .ms2-cardList{width:100%;}
.ms2-potionGrid,.ms2-enchantGrid{flex:1 1 auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;overflow:auto;align-content:start;padding:2px 4px 12px 2px;min-height:0;}
.ms2-potionTile,.ms2-enchantTile{display:flex;align-items:center;gap:11px;padding:11px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:11px;background:var(--dsw-alias-bg-layer-1);color:inherit;text-align:left;cursor:pointer;border-left:3px solid var(--rarity-color,var(--dsw-alias-border-l2));}
.ms2-potionTile:hover,.ms2-enchantTile:hover{border-color:var(--dsw-alias-border-l2);}
.ms2-potionTile.is-selected,.ms2-enchantTile.is-selected{box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,transparent);}
.ms2-potionTile[data-rarity="Common"]{--rarity-color:#8b98a8;}
.ms2-potionTile[data-rarity="Uncommon"]{--rarity-color:#49b6ff;}
.ms2-potionTile[data-rarity="Rare"]{--rarity-color:#f2b84b;}
.ms2-potionIcon,.ms2-enchantIcon{width:48px;height:48px;border-radius:11px;background:var(--dsw-alias-bg-layer-2);display:flex;align-items:center;justify-content:center;overflow:hidden;flex:0 0 auto;}
.ms2-potionIcon img,.ms2-enchantIcon img{width:100%;height:100%;object-fit:cover;}
.ms2-potionBody,.ms2-enchantBody{display:flex;flex-direction:column;gap:3px;min-width:0;}
.ms2-potionBody strong,.ms2-enchantBody strong{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-extraText{border:1px dashed var(--dsw-alias-border-l1);border-radius:8px;padding:8px 10px;background:var(--dsw-alias-bg-layer-2);}
.ms2-extraText p{margin:3px 0 0;font-size:12.5px;white-space:pre-wrap;}
.ms2-modalBackdrop{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(6,8,14,.62);backdrop-filter:blur(3px);}
.ms2-modal{width:min(760px,94vw);max-height:88vh;display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 24px 70px rgba(0,0,0,.45);overflow:hidden;}
.ms2-modal.is-wide{width:min(940px,94vw);}
.ms2-modalHead{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid var(--dsw-alias-border-l1);background:linear-gradient(90deg,color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-layer-1));}
.ms2-modalHead h3{font-size:15px;margin:0;}
.ms2-modalBody{padding:16px 18px;overflow:auto;display:flex;flex-direction:column;gap:10px;}
/* "Generate from design" review list: blocked candidates show the exact terms to add */
.ms2-designGenList{display:flex;flex-direction:column;gap:8px;padding-right:4px;}
.ms2-designGenBar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.ms2-designGenBar .ms2-input{flex:1 1 240px;min-width:180px;}
.ms2-designGenRow{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-base);}
.ms2-designGenRow.is-blocked{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 6%,var(--dsw-alias-bg-base));}
.ms2-designGenHead{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.ms2-designGenHead code{font-family:ui-monospace,Consolas,monospace;font-size:11.5px;color:var(--dsw-alias-label-secondary);}
.ms2-designGenMissing{font-size:12px;line-height:1.6;color:var(--dsw-alias-state-error-primary,#e5484d);}
.ms2-designGenMissing ul{margin:2px 0 0;padding-left:18px;display:grid;gap:2px;}
.ms2-designGenDuplicate{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;line-height:1.6;color:var(--dsw-alias-state-warn-primary,#d19a1f);}
.ms2-designGenDuplicate .ms2-check{color:inherit;}
.ms2-modalActions{display:flex;justify-content:flex-end;gap:8px;border-top:1px solid var(--dsw-alias-border-l1);padding-top:12px;margin-top:2px;}
.ms2-projectWizardIntro{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);font-size:12.5px;}
.ms2-projectWizardIntro strong{display:flex;align-items:center;gap:6px;font-weight:600;}
.ms2-projectWizardIntro .ms2-pill{margin-left:auto;}
.ms2-sourceOnboarding{width:100%;}
.ms2-sourceOnboarding .ms2-page{max-width:760px;width:100%;height:auto;max-height:calc(100vh - 130px);border:1px solid var(--dsw-alias-border-l1);border-radius:16px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 18px 50px rgba(0,0,0,.22);}
.ms2-sourceSetup{display:flex;flex-direction:column;align-items:flex-start;gap:10px;padding:28px;border:1px solid var(--dsw-alias-border-l1);border-radius:16px;background:linear-gradient(145deg,var(--dsw-alias-bg-layer-1),color-mix(in srgb,var(--dsw-alias-brand-primary) 6%,var(--dsw-alias-bg-layer-1)));}
.ms2-sourceSetup h2{font-size:22px;margin:2px 0 0;}
.ms2-sourceSetup p{margin:0;font-size:13.5px;line-height:1.7;color:var(--dsw-alias-label-secondary);max-width:66ch;}
.ms2-sourceSetupIcon{width:68px;height:68px;border-radius:18px;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#6a5cff,#3f8cff);color:#fff;box-shadow:0 10px 26px rgba(72,91,255,.3);}
.ms2-sourceStatus{display:flex;align-items:center;gap:8px;padding:8px 11px;border:1px solid var(--dsw-alias-border-l1);border-radius:9px;background:var(--dsw-alias-bg-layer-1);font-size:12px;color:var(--dsw-alias-label-secondary);min-width:0;}
.ms2-sourceStatus code{font-size:12px;color:#9ad4ff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:58%;}
.ms2-sourceStatus .ms2-pill{margin-left:auto;}
.ms2-sourceStatus .ms2-pill + .ms2-pill{margin-left:0;}
.ms2-sourceGlob{width:110px;min-width:0!important;}
.ms2-sourceSplit{gap:12px;}
.ms2-sourceTree{flex:0 0 390px;display:flex;flex-direction:column;min-height:0;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);overflow:hidden;}
.ms2-sourceTreeHead{display:flex;align-items:center;gap:7px;padding:7px 8px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);flex:0 0 auto;}
.ms2-sourceTreePath{font-family:ui-monospace,Consolas,monospace;font-size:11.5px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-sourceRow{display:flex;align-items:center;gap:6px;width:100%;padding:6px 9px;border:0;border-bottom:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-primary);font-size:12.5px;text-align:left;cursor:pointer;}
.ms2-sourceRow:hover{background:var(--dsw-alias-bg-layer-2);}
.ms2-sourceRow span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-sourceResults{flex:1 1 auto;overflow:auto;min-height:0;}
.ms2-sourceResult{display:flex;flex-direction:column;gap:2px;width:100%;padding:6px 9px;border:0;border-bottom:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-primary);text-align:left;cursor:pointer;}
.ms2-sourceResult:hover{background:var(--dsw-alias-bg-layer-2);}
.ms2-sourceResult code{font-size:10.5px;color:#9ad4ff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-sourceResult span{font-size:11.5px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ms2-sourceViewer{flex:1 1 auto;min-width:0;min-height:0;display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);overflow:hidden;}
.ms2-sourceViewerHead{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);flex:0 0 auto;flex-wrap:wrap;}
.ms2-sourceViewerHead code{font-size:11.5px;color:#9ad4ff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:60%;}
.ms2-sourceViewerHead .ms2-btn{margin-left:auto;}
.ms2-sourceCode{flex:1 1 auto;min-height:0;margin:0;border:0;border-radius:0;overflow:auto;font-size:11.5px;line-height:1.55;}
@media (max-width:1100px){.ms2-sourceTree{flex-basis:300px;}}
@media (max-width:900px){.ms2-sourceSplit{flex-direction:column;}.ms2-sourceTree{flex:0 0 36vh;}.ms2-sourceViewer{flex:1 1 auto;max-height:46vh;}}

.ms2-root ::-webkit-scrollbar{width:9px;height:9px;}
.ms2-root ::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--dsw-alias-label-secondary) 30%,transparent);border-radius:999px;border:2px solid transparent;background-clip:padding-box;}
.ms2-root ::-webkit-scrollbar-track{background:transparent;}
@media (max-width:1100px){
  .ms2-nav{flex-basis:64px;padding:10px 8px;}
  .ms2-navItem{justify-content:center;padding:9px 6px;}
  .ms2-navItem span{display:none;}
  .ms2-navGroupLabel{display:none;}
  .ms2-navGroup{margin-bottom:8px;}
  .ms2-navItem.is-active:before{left:-8px;}
  .ms2-detailPane{flex-basis:340px;}
  .ms2-keywordList{flex-basis:300px;}
  .ms2-presetSide{flex-basis:280px;}
}
@media (max-width:900px){
  .ms2-page{padding:14px;}
  .ms2-effectRow{grid-template-columns:1fr 1fr;}
  .ms2-effectRow .ms2-iconBtn{justify-self:start;}
  .ms2-eventOptionRow{grid-template-columns:1fr 1fr;}
  .ms2-library,.ms2-split,.ms2-codeSplit,.ms2-presetGrid,.ms2-knowledge,.ms2-sourceSplit{flex-direction:column;height:auto;overflow:visible;}
  .ms2-grid{max-height:42vh;}
  .ms2-detailPane,.ms2-presetSide,.ms2-split .ms2-list,.ms2-codeSplit .ms2-list{flex-basis:auto;max-height:46vh;}
    .ms2-charHero{flex-direction:column;align-items:flex-start;padding:18px;}

  .ms2-charDetailGrid{grid-template-columns:1fr;}
  .ms2-externalDoc{flex-wrap:wrap;}
  .ms2-charGrid{grid-template-columns:1fr;}
  .ms2-quick{grid-column:1 / -1;}
  .ms2-projectChip code{display:none;}
  .ms2-hero{flex-direction:column;align-items:flex-start;}
  .ms2-heroArt{display:none;}
  .ms2-knowledgeNav{flex-basis:auto;max-height:30vh;}
}
@media (prefers-reduced-motion:reduce){.ms2-cardTile,.ms2-btn{transition:none;}.ms2-cardTile:hover{transform:none;}}
`

    function StudioIcon({ size }) {
      return h('svg', {
        viewBox: '0 0 24 24',
        width: size || 20,
        height: size || 20,
        'aria-hidden': true,
        style: { display: 'block' },
      },
        h('path', { d: 'M5 4h9l5 5v11H5z', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' }),
        h('path', { d: 'M14 4v5h5', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' }),
        h('path', { d: 'M8 12h8M8 15h6', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'mod-studio: dictionaries')
        ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
          inject: () => ({
            t,
            directoryKind: async () => {
              if (ctx.get('remote')?.$host?.isLoopback === true && typeof globalThis.__DSH_DIRECTORY_PICKER__?.pick === 'function') return 'native'
              return (await api('directory-capability')).kind
            },
            pickNativeDirectory: async () => {
              const desktop = globalThis.__DSH_DIRECTORY_PICKER__
              if (ctx.get('remote')?.$host?.isLoopback === true && typeof desktop?.pick === 'function') return await desktop.pick()
              const workspace = ctx.get('uiWorkspace')
              if (typeof workspace?.pickDirectory !== 'function') throw new Error(t('source.pickUnavailable'))
              return await workspace.pickDirectory()
            },
            listDirectory: async (path, signal) => {
              const workspace = ctx.get('uiWorkspace')
              if (typeof workspace?.listDirectory !== 'function') throw new Error(t('source.pickUnavailable'))
              return await workspace.listDirectory(path, signal)
            },
          }),
        }, StudioDirectoryPanel)), 'mod-studio: main panel')
        ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 15,
          locale: NS,
          label: () => t('panel.label'),
        }, StudioIcon)), 'mod-studio: sidebar entry')
      },
    }
  },
})

























