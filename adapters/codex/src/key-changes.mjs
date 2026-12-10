// Keep the before image until stale cleanup has been allowed or deferred.
export function localizationDelta(path,before,after){
  const changes=[]
  for(const key of new Set([...Object.keys(before),...Object.keys(after)])){
    const type=!Object.hasOwn(after,key)?'remove':!Object.hasOwn(before,key)?'create':'update'
    if(type==='update'&&JSON.stringify(before[key])===JSON.stringify(after[key]))continue
    changes.push({path,key,type})
  }
  return changes
}
export function transformKeyChanges(source){
  for(const [anchor,replacement] of [
    ['  const localizationPlans = []','  const keyChanges = []\n  const delta = '+localizationDelta.toString()+'\n  const localizationPlans = []'],
    ['const plan = { relative, existing, nextOwned, changed: false, staleKeys: [] }',
     'const plan = { relative, existing, nextOwned, changed: false, staleKeys: [], original: { ...existing } }'],
    ["    operations.push({ relative, kind: 'localization', content:", "    if (plan.changed) for (const entry of delta(relative,plan.original,existing)) keyChanges.push(entry)\n    operations.push({ relative, kind: 'localization', content:"],
    ['return {token,changes,conflicts:blockedChanges','return {token,changes,keyChanges,conflicts:blockedChanges'],
    ['    written:inspection?journalOperations','    keyChanges,\n    written:inspection?journalOperations']
  ]){
    if(source.split(anchor).length!==2)throw Error('Unsupported localization delta anchor: '+anchor)
    source=source.replace(anchor,()=>replacement)
  }
  return source
}
