import {transformProjectLayout} from './project-layout.mjs'
import {transformCardScan} from './card-scan.mjs'
import {transformCharacterOwnership} from './character-ownership.mjs'
import {equipmentCatalog} from './equipment-catalog.mjs'
import {transformKeyChanges} from './key-changes.mjs'
import {transformRelics} from './relic-scan.mjs'
import {transformTerms} from './term-scan.mjs'
import {transformVanillaKeywords} from './vanilla-card.mjs'
import {transformPowerDuration} from './power-duration.mjs'
// Upstream 1.0.21 walks into an output array; its namespace fallback mistakenly
// reads the function's undefined return value instead of that array.
export function transformServer(input, topics = []) {
  const marker = 'const KNOWLEDGE_TOPICS = new Set(['
  if (topics.length && input.split(marker).length !== 2) throw Error('Unsupported knowledge allowlist anchor')
  const source = input.replace(/\r\n/g, '\n').replace(marker, marker + '...' + JSON.stringify(topics) + ',')
  const anchor = "    const candidates = await walkFiles(root, '', 0, [])"
  if (source.split(anchor).length !== 2) throw new Error('Unsupported upstream namespace discovery anchor.')
  const start=source.indexOf('  const deckBlock = /StartingDeck')
  const end=source.indexOf('  const startingCardCounts =',start)
  if(start<0||end<0)throw Error('Unsupported starter initializer')
  let transformed=source.slice(0,start)+String.raw`  const declarations = block.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, '')
  const deckBlock = /\b(?:Local)?StartingDeck\s*=>\s*([^;]*);/.exec(declarations)?.[1] ?? ''
  const relicBlock = /\b(?:Local)?StartingRelics\s*=>\s*([^;]*);/.exec(declarations)?.[1] ?? ''
`+source.slice(end)
  for (const [before, after] of [
    ["    return JSON.parse(await fs.readFile(file, 'utf8'))\n  } catch {\n    return fallback", "    return JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\\uFEFF/, ''))\n  } catch {\n    return fallback"],
    ['    description: rawDescription,\n    descriptionPlain: baseDescription,','    description: rawDescription,\n    ...(category === \'cards\' ? {localizedDescription} : {}),\n    descriptionPlain: baseDescription,'],
    // A custom key such as BonusDamage must not create a native Damage upgrade.
    ["  const indexed = new RegExp(`DynamicVars\\\\[[^\\\\]]*${key}[^\\\\]]*\\\\]\\\\.UpgradeValueBy\\\\(\\\\s*(\\\\d+(?:\\\\.\\\\d+)?)`).exec(block)",
     "  const indexed = new RegExp(`DynamicVars\\\\[\\\\s*(?:[\"']${key}[\"']|${key}(?:Var)?\\\\.Key)\\\\s*\\\\]\\\\.UpgradeValueBy\\\\(\\\\s*(\\\\d+(?:\\\\.\\\\d+)?)`).exec(block)"],
    ['  for (const name of names) {\n    const sourceFile = path.join(zhsRoot, name)',"  for (const name of names.filter(name=>name.endsWith('.json'))) {\n    const sourceFile = path.join(zhsRoot, name)"],
    ["  const upgrades = Object.create(null)","  const upgrades = Object.create(null)\n  for (const match of block.matchAll(/DynamicVars\\.Power<\\s*([A-Za-z_][\\w.]*)\\s*>\\s*\\(\\s*\\)\\.UpgradeValueBy\\(\\s*(-?\\d+(?:\\.\\d+)?)/g)) {\n    upgrades[match[1].split('.').pop()] = Number(match[2])\n  }"],
    ["'power-default'])","'power-default','border-attack','border-skill','border-power','plaque','energy'])"],
    ["    poolColorless:","    bigEnergy: readPathProperty(block, ['BigEnergyIconPath'], '', ''),\n    poolColorless:"],
    ["decorate('cards', item, {})", "decorate('cards', item, {bigEnergy: poolItems.find(p=>p.className===item.pool)?.bigEnergy || images.find(x=>/big_energy\\.png$/i.test(x)) || energyIconPath})"],
    ['  const cache = await readJsonFile(TRANSLATION_CACHE, {})',`  async function checkedLocale(file) {
    const relative=path.relative(project.root,file)
    await safeProjectPath(project.root,relative)
    let parent=project.root
    for(const part of relative.split(path.sep)){
      parent=path.join(parent,part)
      const info=await fs.lstat(parent).catch(e=>{if(e.code!=='ENOENT')throw e;return null})
      if(!info)return null
      if(info.isSymbolicLink() || (!info.isDirectory() && (!info.isFile() || info.nlink!==1)))throw new StudioError('mod-studio/unsafe-locale','翻译不接受链接或特殊文件。')
      if(parent===file)return info
    }
  }
  for(const name of names){
    await checkedLocale(path.join(zhsRoot,name))
    await checkedLocale(path.join(enRoot,name))
  }
  const cache = await readJsonFile(TRANSLATION_CACHE, {})`],
    ['const stat = await fs.stat(sourceFile).catch(() => null)','const stat = await checkedLocale(sourceFile)'],
    ['    const operation = operations[index]\n    const absolute = await safeProjectPath(root, operation.relative)',`    const operation = operations[index]
    if (inspection && journalOperations[index].before===journalOperations[index].after) continue
    const absolute = await safeProjectPath(root, operation.relative)`],
    ['    written,\n    updated,\n    removed,\n    conflicts,',`    written:inspection?journalOperations.filter(x=>x.before===null&&x.after!==null).map(x=>x.relative):written,
    updated:inspection?journalOperations.filter(x=>x.before!==null&&x.after!==null&&x.before!==x.after).map(x=>x.relative):updated,
    removed,
    conflicts,`],
    ['const characterPotionPool = activeCharacter && !potion.pool ? characterPoolNames(activeCharacter.className).potionPool : null',
     'const characterPotionPool = potion.pool || (activeCharacter ? characterPoolNames(activeCharacter.className).potionPool : null)'],
    ["async function syncProject(store, drafts) {","async function syncProject(store, drafts, inspection) {"],
    ["  const recoveryConflicts = await recoverSyncJournal(root)","  if (inspection && await currentHash(await safeProjectPath(root,path.join(MANIFEST_DIR,'sync-journal.json')))!==null) throw new StudioError('mod-studio/pending-journal','上次写入中断，请先恢复写入记录，再重新预览。')\n  const recoveryConflicts = inspection ? [] : await recoverSyncJournal(root)"],
    ["  await writeJsonFile(journalFile, { version: 1, id: nextManifest.syncTransaction","  if (inspection) {\n    const token = hashOf(JSON.stringify([root,beforeManifestHash,journalOperations,[...snapshots],conflicts,drafts]))\n    if (inspection.preview) {\n      const changes = []\n      for (const [i,op] of operations.entries()) {\n        const pair=journalOperations[i]\n        if (pair.before===pair.after) continue\n        changes.push({path:op.relative,type:pair.after===null?'remove':pair.before===null?'create':'update',section:pair.section,...(op.kind==='code'&&op.relative.endsWith('.cs')?{previewCode:op.content,priorHash:pair.before}:{})})\n      }\n      const blockedChanges = conflicts.map(x=>{\n        const generated=x.key ? desiredLoc.get(x.path)?.get(x.key) : files.get(x.path)\n        const proposed=x.key ? JSON.stringify(generated,null,2) : generated\n        return {...x,generated:typeof proposed==='string'?proposed.slice(0,64000):null}\n      })\n      return {token,changes,conflicts:blockedChanges,diagnostics:collectDraftDiagnostics(project,drafts)}\n    }\n    if (!inspection.token || inspection.token!==token) throw new StudioError('mod-studio/stale-preview','文件或预设已变化，请重新预览。')\n  }\n  await writeJsonFile(journalFile, { version: 1, id: nextManifest.syncTransaction"],
    ["  async function sync(value) {","  async function sync(value, inspection) {"],
    ["    const report = await syncProject({ snapshot }, drafts)","    const report = await syncProject({ snapshot }, drafts, inspection)"],
    ["            if (action === 'preview-generation') {","            if (action === 'sync-recover') { return json(200,{ok:true,conflicts:await recoverSyncJournal(store.snapshot().project.root)}) }\n            if (action === 'sync-inspect') {\n              return json(200,{ok:true,...await syncProject(store,store.snapshot().drafts,{preview:true})})\n            }\n            if (action === 'sync-apply') {\n              const report=await store.sync(null,{token:body.token})\n              return json(200,{ok:true,report,...summary(store)})\n            }\n            if (action === 'preview-generation') {"],
    ['store.compileProject({ timeoutMs: body.timeoutMs })','store.compileProject({ timeoutMs: body.timeoutMs, signal: request.signal })'],
    ['cwd: root, timeout, windowsHide: true, maxBuffer: 16', 'cwd: root, timeout, signal: input.signal, windowsHide: true, maxBuffer: 16'],
    ['if (error.killed) throw new StudioError(\'mod-studio/compile-timeout\'', "if (input.signal?.aborted) throw new StudioError('mod-studio/compile-cancelled', '已取消编译。')\n      if (error.killed) throw new StudioError('mod-studio/compile-timeout'"],
  ]) {
    if (transformed.split(before).length !== 2) throw Error('Unsupported compile anchor: ' + before)
    transformed = transformed.replace(before,after)
  }
  transformed = transformPowerDuration(transformed)
  transformed = transformVanillaKeywords(transformProjectLayout(transformCharacterOwnership(transformed)))
  return "export const supportsSyncInspection = true\nexport { localizationEntries, localizationPrefixes, resolveGameText, appendCardKeywords, buildKeywordMap, cardSpec, fallbackCardText, scanProject, readManifest as readStudioOwnership, preserveCharacterAliases }\n"+transformCardScan(transformKeyChanges(transformRelics(transformTerms(transformed))),equipmentCatalog).replace(anchor, "    const candidates = []\n    await walkFiles(root, '', 0, candidates)")
}
