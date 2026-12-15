// Previous templates emitted whole-line comments. Keep them at their
// original code boundaries and retain CRLF/BOM. Only exact manifest matches
// are eligible. Never use old file contents to populate a new path.
function preserveTemplateComments(previous,generated) {
  if(!previous)return generated
  const lines=previous.match(/[^\n]*\n|[^\n]+$/g)||[]
  const code=line=>line.trim()&&!/^\s*\/\//.test(line)
  const next=generated.split('\n').filter(code)
  const old=lines.filter(code)
  if(next.length===old.length){
    let index=0
    return lines.map(line=>code(line)?next[index++]+(line.match(/\r?\n$/)?.[0]||''):line).join('')
  }
  // Structural changes may shift an old TODO or its enclosing member. Keep
  // the complete, ordered comments next to the closest surviving statement.
  const output=generated.split('\n')
  const result=[]
  let cursor=0
  for(const line of lines){
    if(/^\s*\/\//.test(line)){
      result.push(line.endsWith('\n')?line:line+'\n')
      continue
    }
    const statement=line.replace(/\r?\n$/,'')
    if(!statement.trim())continue
    const index=output.indexOf(statement,cursor)
    if(index<0)continue
    while(cursor<=index)result.push(output[cursor++]+'\n')
  }
  return result.join('')+output.slice(cursor).join('\n')
}

// These helpers are inserted into the pinned engine, so the packaged server
// uses the same scanner, localization keys and journal as a regular sync.
function characterOutputs(className, scan) {
  const pools = characterPoolNames(className)
  const kinds = new Map([[className, 'character'], [pools.cardPool, 'pool'],
    [pools.relicPool, 'relicPool'], [pools.potionPool, 'potionPool']])
  const files = new Set([...kinds.keys()].map(name => generatedPath('characters', name + '.cs')))
  const confirmed = new Set()
  const others = new Set()
  for (const item of scan?.items || []) {
    const file = item.file.replace(/\\/g, '/')
    if (kinds.get(item.className) === item.kind) {
      files.add(file)
      confirmed.add(file)
    } else others.add(file)
  }
  // A file containing other declarations cannot be deleted as a unit.
  for (const file of others) confirmed.delete(file)
  return { files, confirmed, kinds }
}

async function checkDeletionJournal(root) {
  const journal = await safeProjectPath(root, path.join(MANIFEST_DIR, 'sync-journal.json'))
  if (await currentHash(journal) !== null) {
    throw new StudioError('mod-studio/pending-journal', '上次写入中断，请先恢复写入记录，再删除。')
  }
}

function deletionScope(project, groups) {
  const files = new Set()
  const localization = new Map()
  for (const [kind, names] of Object.entries(groups)) {
    const relative = (project.modId ?? 'Mod') + '/localization/zhs/' + kind + '.json'
    const keys = new Set()
    for (const name of names) {
      if (typeof name !== 'string' || !/^[A-Za-z_]\w*$/.test(name)) continue
      if (kind !== 'characters') files.add(generatedPath(kind, name + '.cs'))
      const key = localizedKey(project, kind.slice(0,-1).toUpperCase(), name)
      for (const suffix of kind === 'relics' ? ['title','description','flavor'] : ['title','description']) {
        keys.add(key + '.' + suffix)
      }
    }
    if (keys.size) localization.set(relative, keys)
  }
  return { files, localization, backups: new Map(), kept: [] }
}

// The active and saved copies can both be renamed before the next sync.
// Preserve the generated identity alongside the existing hash baselines.
function characterOwners(manifest, project, character) {
  const owners = new Map()
  for (const entry of Array.isArray(manifest.characterOwners) ? manifest.characterOwners : []) {
    if (entry?.uid && /^[A-Za-z_]\w*$/.test(entry.className) && typeof entry.key === 'string') {
      owners.set(entry.className, entry)
    }
  }
  if (character?.uid && character.enabled !== false && /^[A-Za-z_]\w*$/.test(character.className)) {
    const {uid, className} = character
    owners.set(className, {uid, className, key:localizedKey(project, 'CHARACTER', className)})
  }
  return owners
}

// Older manifests have hashes but no UIDs. Remember the last known name in
// the private drafts file before a save overwrites both active and saved names.
function preserveCharacterAliases(previous, next, manifest) {
  const aliases = new Map()
  const retained = new Set([next.character, ...next.characters].map(entry => entry?.uid))
  const previousAliases = Array.isArray(previous._codexCharacterAliases) ? previous._codexCharacterAliases : []
  for (const entry of [...previousAliases, previous.character, ...previous.characters]) {
    if (!entry?.uid || !retained.has(entry.uid) || !/^[A-Za-z_]\w*$/.test(entry.className)) continue
    if (!Object.hasOwn(manifest.files, generatedPath('characters', entry.className + '.cs'))) continue
    aliases.set(entry.className, {uid:entry.uid, className:entry.className})
  }
  delete next._codexCharacterAliases
  if (aliases.size) next._codexCharacterAliases = [...aliases.values()]
}

async function releaseCharacterPreset(root, project, scan, drafts, next, matches, uid) {
  await checkDeletionJournal(root)
  const manifest = await readManifest(root)
  const owners = characterOwners(manifest)
  const names = new Set()
  const protectedNames = new Set()
  const aliases = Array.isArray(drafts._codexCharacterAliases) ? drafts._codexCharacterAliases : []
  for (const entry of [...aliases, drafts.character, ...drafts.characters, next.character, ...next.characters]) {
    if (!entry || !/^[A-Za-z_]\w*$/.test(entry.className)) continue
    if (matches(entry)) names.add(entry.className)
    else protectedNames.add(entry.className)
  }
  if (uid) for (const entry of owners.values()) {
    if (entry.uid === uid) names.add(entry.className)
    else protectedNames.add(entry.className)
  }
  const removed = {preset:true, files:[], localization:[]}
  const keys = new Set()
  const keyOf = name => owners.get(name)?.key || localizedKey(project, 'CHARACTER', name)
  const protectedFiles = new Set([...protectedNames].flatMap(name => [...characterOutputs(name, null).files]))
  const protectedKeys = new Set([...protectedNames].map(keyOf))
  for (const name of names) {
    if (protectedNames.has(name)) continue
    const key = keyOf(name)
    if (!protectedKeys.has(key)) {
      keys.add(key + '.title')
      keys.add(key + '.description')
    }
    for (const file of characterOutputs(name, scan).files) {
      if (!protectedFiles.has(file) && Object.hasOwn(manifest.files, file)) {
        manifest.released ??= {}
        manifest.released[file] = {version:1,source:'character',hash:manifest.files[file]}
        delete manifest.files[file]
        removed.files.push(file)
      }
    }
    owners.delete(name)
  }
  const relative = (project.modId ?? 'Mod') + '/localization/zhs/characters.json'
  const entries = manifest.localization[relative]
  if (entries) {
    const list = Array.isArray(entries)
    for (const key of list ? entries : Object.keys(entries)) {
      if (!keys.has(key)) continue
      removed.localization.push(key)
      if (!list) delete entries[key]
    }
    if (list) manifest.localization[relative] = entries.filter(key => !keys.has(key))
    if (!Object.keys(manifest.localization[relative]).length) delete manifest.localization[relative]
  }
  if (removed.files.length || removed.localization.length) {
    manifest.characterOwners = [...owners.values()]
    await writeJsonFile(await safeProjectPath(root, path.join(MANIFEST_DIR, MANIFEST_FILE)), manifest)
  }
  return removed
}

// Called only after nextManifest has copied *all* original ownership. The
// stale pass sees a projection; nothing outside it can be written or retired.
async function restrictRetirement(root, manifest, scope, blocked) {
  if (scope.classes) {
    for (const file of scope.classes.files) {
      const absolute = await safeProjectPath(root, file)
      const text = await fs.readFile(absolute, 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error
        return null
      })
      if (text !== null) {
        const hash = hashOf(text)
        const owned = Object.hasOwn(manifest.files, file)
        // A banner can identify a released output, never override a known hash.
        if (blocked.has(file) || !scope.classes.confirmed.has(file)
          || (owned ? manifest.files[file] !== hash : manifest.released?.[file]?.hash !== hash ||
            manifest.released?.[file]?.version !== 1 || manifest.released?.[file]?.source !== 'character')) {
          scope.kept.push(file)
          continue
        }
        scope.backups.set(file, text)
        manifest.files[file] = hash
      }
      scope.files.add(file)
    }
  }
  for (const file of Object.keys(manifest.files)) if (!scope.files.has(file)) delete manifest.files[file]
  for (const [file, entries] of Object.entries(manifest.localization)) {
    const targets = scope.localization.get(file)
    const keys = Array.isArray(entries) ? entries : Object.keys(entries)
    if (!targets || !keys.some(key => targets.has(key))) delete manifest.localization[file]
  }
}

async function backupRetirement(root, scope, removed) {
  if (!scope?.classes) return
  // Ritsu can register an entry with the active pool even if draft.pool is
  // empty. Do not cascade to an unselected item or leave it uncompilable.
  const retiring = new Set(removed)
  const names = new Set(scope.scan.items.filter(item =>
    scope.classes.files.has(item.file) && retiring.has(item.file)).map(item => item.className))
  for (const item of scope.scan.items) {
    if (!item.isGenerated || !['card','relic','potion'].includes(item.kind)) continue
    const refs = [...item.attributes.join(' ').matchAll(/\btypeof\s*\(\s*([\w.]+)\s*\)/g)]
      .map(match => match[1].split('.').at(-1))
    if (retiring.has(item.file)) {
      if (!scope.starters.has(item.file) && refs.length && !refs.some(name => scope.classes.kinds.has(name))) {
        throw new StudioError('mod-studio/character-in-use',
          item.className + ' 的代码仍注册在其他池，未删除。请先预览并写入所属池变更。')
      }
      continue
    }
    const target = refs.find(name => names.has(name))
    if (target) throw new StudioError('mod-studio/character-in-use',
      item.className + ' 仍引用 ' + target + '。请先调整所属池或起始项，预览并写入后再删除角色。')
  }
  for (const [file, text] of scope.backups) {
    if (!removed.includes(file)) continue
    const backup = await safeProjectPath(root, scope.backupDir + '/' + file)
    await fs.mkdir(path.dirname(backup), {recursive:true})
    await fs.writeFile(backup, text, {encoding:'utf8',flag:'wx'})
  }
}

function updateCharacterOwners(manifest, nextManifest, project, character, operations) {
  const generated = character && operations.some(op => op.kind === 'code'
    && op.relative === generatedPath('characters', character.className + '.cs'))
  const owners = characterOwners(manifest, project, generated ? character : null)
  const entries = nextManifest.localization[(project.modId ?? 'Mod') + '/localization/zhs/characters.json'] || {}
  nextManifest.characterOwners = [...owners.values()].filter(({className, key}) =>
    [...characterOutputs(className, null).files].some(file => Object.hasOwn(nextManifest.files, file))
    || Object.hasOwn(entries, key + '.title') || Object.hasOwn(entries, key + '.description'))
}

export function transformCharacterOwnership(source) {
  const replace = (anchor, replacement) => {
    if (source.split(anchor).length !== 2) throw Error('Unsupported character ownership anchor: ' + anchor)
    source = source.replace(anchor, () => replacement)
  }
  const section = (start, end, replacement) => {
    const left = source.indexOf(start)
    const right = source.indexOf(end, left)
    if (left < 0 || right < 0) throw Error('Unsupported character ownership section: ' + start)
    replace(source.slice(left, right), replacement)
  }
  replace('async function scanProject(root, modId = null) {',
    preserveTemplateComments.toString()+'\nconst legacyTemplates = new WeakMap()\nasync function scanProject(root, modId = null) {\n  const previousTemplates=new Map()')
  replace("    if (!text) continue\n    const namespace = /namespace",`    if (!text) continue
    if (ownership.files?.[relative] && /^\\uFEFF?\\/\\/ <auto-generated by (?:StS2 Creation Studio|Mod Studio)/.test(text)
      && ownership.files[relative]===hashOf(text)) previousTemplates.set(relative,text)
    const namespace = /namespace`)
  replace('  const finalCounts = Object.create(null)', '  legacyTemplates.set(items,previousTemplates)\n  const finalCounts = Object.create(null)')
  replace('  if (tipsCode) files.set(generatedPath(\'hoverTips\', \'ModHoverTips.cs\'), tipsCode)',
    `  if (tipsCode) files.set(generatedPath('hoverTips', 'ModHoverTips.cs'), tipsCode)
  const templates=legacyTemplates.get(scan?.items)
  if (templates?.size) for(const [relative,content] of files) {
    if(templates.has(relative)) files.set(relative,preserveTemplateComments(templates.get(relative),content))
  }`)
  replace('    const { files } = draftFiles(project, next, scratchScan)',
    '    legacyTemplates.set(scratchScan.items,legacyTemplates.get(scan?.items))\n    const { files } = draftFiles(project, next, scratchScan)')
  const helpers = [characterOutputs, checkDeletionJournal, deletionScope, characterOwners, preserveCharacterAliases, releaseCharacterPreset,
    restrictRetirement, backupRetirement, updateCharacterOwners].join('\n\n')
  replace('async function syncProject(store, drafts, inspection) {',
    helpers + '\n\nasync function syncProject(store, drafts, inspection, retirement) {')
  replace('  async function sync(value, inspection) {', '  async function sync(value, inspection, retirement) {')
  replace('    const next = normalizeDrafts(value)', '    const next = normalizeDrafts(value)\n    preserveCharacterAliases(drafts, next, manifest)')
  replace('    if (value) await saveDrafts(value)\n    const report = await syncProject({ snapshot }, drafts, inspection)',
    `    if (value && !retirement) await saveDrafts(value)
    const report = await syncProject({ snapshot }, retirement ? value : drafts, inspection, retirement)
    if (retirement) await saveDrafts(value)`)
  replace('if (inspection && await currentHash(', 'if ((inspection || retirement) && await currentHash(')
  replace('const recoveryConflicts = inspection ?', 'const recoveryConflicts = inspection || retirement ?')
  replace('  for (const [relative, record] of Object.entries(pendingRecovery)) {',
    `  for (const [relative, record] of Object.entries(pendingRecovery)) {
    if (retirement && !retirement.files.has(relative) && !retirement.classes?.files.has(relative)
      && !retirement.localization.has(relative)) continue`)
  replace('const { files, skipped } = draftFiles(project, drafts, scan)\n  const written',
    'const { files, skipped } = retirement ? {files:new Map(), skipped:[]} : draftFiles(project, drafts, scan)\n  const written')
  replace('  const desiredLoc = new Map(', `  if (retirement) await restrictRetirement(root, manifest, retirement, blocked)
  const desiredLoc = retirement ? new Map() : new Map(`)
  replace('    if (owned && origin && origin !== owner) {',`    if (!retirement && owned && !origin && !files.has(relative) && existing === owned) {
      conflicts.push({path:relative,reason:'unverified-profile'})
      continue
    }
    if (owned && origin && origin !== owner) {`)
  replace('      if (wasOwned && owned[key]?.owner && owned[key].owner !== owner) {',`      if (!retirement && matches && !owned[key]?.owner && !entries.has(key)) {
        conflicts.push({path:relative,key,reason:'unverified-profile'})
        continue
      }
      if (wasOwned && owned[key]?.owner && owned[key].owner !== owner) {`)
  replace('    for (const key of new Set([...entries.keys(), ...Object.keys(owned)])) {',
    `    for (const key of new Set([...entries.keys(), ...Object.keys(owned)])) {
      if (retirement && !retirement.localization.get(relative).has(key)) continue`)
  replace('  if (!conflicts.length) {\n    for (const operation of stale)',
    '  if (retirement || !conflicts.length) {\n    for (const operation of stale)')
  replace('if (!conflicts.length) for (const key of plan.staleKeys)', 'if (retirement || !conflicts.length) for (const key of plan.staleKeys)')
  replace('  await writeJsonFile(journalFile, { version: 1, id: nextManifest.syncTransaction',
    `  updateCharacterOwners(manifest, nextManifest, project, drafts.character, operations)
  await backupRetirement(root, retirement, removed)
  await writeJsonFile(journalFile, { version: 1, id: nextManifest.syncTransaction`)
  section('  // Deleting a character removes its generated pools', '  async function deleteCharacter(input', '')
  section('    await saveDrafts(next)\n    // The character class and its three pools', '    // Report only references', `    const scope = deletionScope(project, {characters:[className], cards:removed.cards, relics:removed.relics, potions:removed.potions})
    scope.starters = new Set((input.drafts ?? drafts).cards?.filter(card => card.starterFor === className)
      .map(card => generatedPath('cards', card.className + '.cs')))
    scope.scan = await scanProject(root, project.modId)
    scope.classes = characterOutputs(className, scope.scan)
    scope.backupDir = [MANIFEST_DIR, 'backups', 'characters', className + '-' + crypto.randomUUID()].join('/')
    const report = await sync(next, undefined, scope)
    removed.files = report.removed.filter(file => scope.classes.files.has(file))
    removed.kept = scope.kept
    removed.backup = removed.files.length ? scope.backupDir : null
`)
  section('    next.character = matches(next.character) ? null : next.character', '    return { removed, drafts: next }', `    const removed = await releaseCharacterPreset(root, project, scan, drafts, next, matches, uid || preset.uid)
    next.character = matches(next.character) ? null : next.character
    next.characters = next.characters.filter(entry => !matches(entry))
    await saveDrafts(next)
    if (removed.files.length || removed.localization.length) await rescan()
`)
  const replacement = '    Object.defineProperty(nextManifest.files, expected, { value: hashOf(content),'
  replace('    // Generate from this preset even when another character was active in drafts.',
    '    await checkDeletionJournal(root)\n    // Generate from this preset even when another character was active in drafts.')
  replace(replacement, '    nextManifest.characterOwners = [...characterOwners(nextManifest, project, preset).values()]\n' + replacement)
  const cardDelete = '    const removePreset = input.preset !== false'
  replace(cardDelete, '    await checkDeletionJournal(root)\n' + cardDelete)
  replace('      await saveDrafts(next)\n      removed.preset = true', '      if (!removeCode) await saveDrafts(next)\n      removed.preset = true')
  replace('      report = await sync(next)', '      report = await sync(next, undefined, deletionScope(project, {cards:[className]}))')
  replace('      for (const file of owned) {\n        await fs.rm(await safeProjectPath(root, file), { force: true })',
    `      for (const file of owned) {
        const absolute = await safeProjectPath(root, file)
        if (Object.hasOwn(nextManifest.files, file) && await currentHash(absolute) !== nextManifest.files[file]) {
          throw new StudioError('mod-studio/user-edited', '卡牌代码已修改，未删除：' + file)
        }
      }
      for (const file of owned) {
        await fs.rm(await safeProjectPath(root, file), { force: true })`)
  replace("      const key = localizedKey(project, 'CARD', className)\n      for (const [file, entries] of Object.entries(nextManifest.localization)) {",
    `      const key = localizedKey(project, 'CARD', className)
      for (const [file, entries] of Object.entries(nextManifest.localization)) {
        if (file !== (project.modId ?? 'Mod') + '/localization/zhs/cards.json') continue`)
  return source
}
