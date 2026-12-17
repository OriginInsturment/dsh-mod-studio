import { open, mkdir, readFile, writeFile, rename, lstat, rm } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'

const key = root => process.platform === 'win32' ? root.toLowerCase() : root
export function createLocalData(dataRoot, guardData) {
  const recentFile = path.join(dataRoot, 'codex/recent.json')
  const recordFile = (root,kind,modId) => path.join(dataRoot, 'codex',kind,
    createHash('sha256').update(modId===undefined?key(root):JSON.stringify([key(root),modId])).digest('hex').slice(0,16) + '.json')
  async function read(file, missing) {
    await guardData(file)
    try {
      const info = await lstat(file)
      if (!info.isFile() || info.nlink > 1) throw Error('Invalid studio data file')
      return JSON.parse(await readFile(file,'utf8'))
    } catch (error) { if (error.code === 'ENOENT') return missing; throw error }
  }
  async function save(file, value) {
    await guardData(file)
    await mkdir(path.dirname(file),{ recursive:true })
    const tmp = file + '.' + randomUUID() + '.tmp'
    await guardData(tmp)
    await writeFile(tmp, JSON.stringify(value), {flag:'wx'})
    await guardData(file)
    try { await rename(tmp,file) } finally { await rm(tmp,{force:true}).catch(()=>{}) }
  }
  async function list() {
    const entries = await read(recentFile, [])
    if (!Array.isArray(entries) || entries.some(x => typeof x?.root !== 'string' || !x.root)) throw Error('Invalid recent projects')
    return entries
  }
  async function update(root, entry, previous, active) {
    const items = (await list()).filter(x => key(x.root) !== key(root) && (!previous || key(x.root) !== key(previous)))
    if (entry) items.unshift(entry)
    const recent = items.slice(0,5)
    // Create-only must not evict the identity used to restore the current project.
    if (active && items.length>5) {
      const current=items.find(x=>key(x.root)===key(active))
      if (current && !recent.includes(current)) recent[4]=current
    }
    await save(recentFile,recent)
    return recent
  }
  return {
    sourceDraft:{get:(root,id)=>read(recordFile(root,'source-drafts',id),null),save:(root,id,value)=>save(recordFile(root,'source-drafts',id),value)},
    personalTemplates:{async exclusive(fn){
      const file=path.join(dataRoot,'codex/layout-templates.lock')
      await guardData(file)
      await mkdir(path.dirname(file),{recursive:true})
      const handle=await open(file,'wx').catch(e=>{if(e.code==='EEXIST')throw Error('个人模板正在被修改，请刷新后重试。');throw e})
      try{return await fn()}finally{await handle.close();await rm(file,{force:true})}
    },get:()=>read(path.join(dataRoot,'codex/layout-templates.json'),[]),save:value=>save(path.join(dataRoot,'codex/layout-templates.json'),value)},
    projectOps:{get:(root,id)=>read(recordFile(root,'project-ops',id),null),save:(root,id,value)=>save(recordFile(root,'project-ops',id),value)},
    testIssues:{
      get:(root,modId)=>read(recordFile(root,'test-issues',modId),null),
      save:(root,value)=>save(recordFile(root,'test-issues',value.modId),value)
    },
    testDeployments:{
      get:(root,modId)=>read(recordFile(root,'test-deployments',modId),null),
      save:(root,value)=>save(recordFile(root,'test-deployments',value.modId),value)
    },
    ruleDecisions: {
      get:(root,modId)=>read(recordFile(root,'rule-decisions',modId),null),
      save:(root,value)=>save(recordFile(root,'rule-decisions',value.modId),value)
    },
    implementation: {
      get:(root,modId)=>read(recordFile(root,'implementation',modId),null),
      save:(root,value)=>save(recordFile(root,'implementation',value.modId),value)
    },
    implementationGroups: {
      get:(root,modId)=>read(recordFile(root,'implementation-groups',modId),null),
      save:(root,value)=>save(recordFile(root,'implementation-groups',value.modId),value)
    },
    implementationBackups: {
      get:(root,modId)=>read(recordFile(root,'implementation-backups',modId),null),
      save:(root,value)=>save(recordFile(root,'implementation-backups',value.modId),value)
    },
    entry: {get:root=>read(recordFile(root,'entry-edits'),null),save:(root,value)=>save(recordFile(root,'entry-edits'),value)},
    entryAI: {get:root=>read(recordFile(root,'entry-ai'),null),save:(root,value)=>save(recordFile(root,'entry-ai'),value)},
    review: {
      checkpoint:root=>read(recordFile(root,'recognition-progress'),null),
      remember:(root,value)=>save(recordFile(root,'recognition-progress'),value),
      get:root=>read(recordFile(root,'review'),undefined),
      save:(root,value)=>save(recordFile(root,'review'),value),
      // Same key as the engine's rootKey. Read only: writes still go through save-drafts.
      drafts:root=>read(path.join(dataRoot,'mod-studio','drafts',
        createHash('sha1').update(root.toLowerCase()).digest('hex').slice(0,16)+'.json'),undefined),
    },
    editor: {get:root=>read(recordFile(root,'editors'),null),save:(root,id)=>save(recordFile(root,'editors'),id)},
    cliSettings:{
      get:(root,modId)=>read(recordFile(root,'cli-settings',modId),null),
      save:(root,value)=>save(recordFile(root,'cli-settings',value.modId),value)
    },
    aiSettings: {
      get:(root,modId)=>read(recordFile(root,'ai-settings',modId),null),
      save:(root,value)=>save(recordFile(root,'ai-settings',value.modId),value)
    },
    ui: {get:root=>read(recordFile(root,'ui'),null),save:(root,value)=>save(recordFile(root,'ui'),value)},
    pending: {get:root=>read(recordFile(root,'pending'),null),save:(root,value)=>save(recordFile(root,'pending'),value)},
    recent: { list, add: (root,name,identity={},previous,active) => update(root,{root,name,...identity,openedAt:new Date().toISOString()},previous,active), forget: root => update(root) },
    compile: { get: root => read(recordFile(root,'compile'),null), save: (root,value) => save(recordFile(root,'compile'),value) },
  }
}
