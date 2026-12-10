import test from 'node:test'
import assert from 'node:assert/strict'
test('conflict labels distinguish unmanaged files, edits and duplicate classes',async()=>{
  const {conflictLabel}=await import('../src/shell/workflows.mjs')
  assert.equal(conflictLabel('file-exists'),'已有同名文件')
  assert.equal(conflictLabel('user-edited'),'你改过')
  assert.equal(conflictLabel('class-already-exists'),'已有同名类')
  assert.equal(conflictLabel('other'),'需核对')
})
test('dependencies reject duplicates, framework IDs and silent truncation',async()=>{
  const {dependencyError}=await import('../src/shell/workflows.mjs')
  assert.equal(dependencyError('Some.Lib-1',[]),'')
  for(const id of ['','bad id','a'.repeat(81),'BaseLib','sts2-RitsuLib','ritsulib','demo'])
    assert.ok(dependencyError(id,['Demo']))
  assert.ok(dependencyError('Extra',Array(40).fill('foo')))
})
test('dependency edits use only the current manifest and preserve external additions',async()=>{
  const {manifestDependencies}=await import('../src/shell/workflows.mjs')
  const manifest={dependencies:[{id:'STS2-RitsuLib'},'Configured',{id:'External',min_version:'2.0'},'UsefulBaseLibTools']}
  assert.deepEqual(manifestDependencies(manifest),['Configured','External','UsefulBaseLibTools'])
  assert.deepEqual(manifestDependencies({dependencies:['BaseLib','RitsuLib']}),[])
  assert.deepEqual(manifestDependencies({}),[])
  for(const dependencies of [null,{},['Bad ID'],[{name:'missing'}],['D','d'],Array.from({length:41},(_,i)=>'Mod'+i)])
    assert.equal(manifestDependencies({dependencies}),null)
})
test('compatibility separates references, compile outcomes and actual readback status',async()=>{
  const {compatibility}=await import('../src/shell/release.mjs')
  const states=(reference,build,statuses)=>compatibility(reference,build,statuses.map(status=>({status}))).map(x=>x.tone)
  assert.deepEqual(states(null,null,['未验证']),['none','none','pending'])
  assert.deepEqual(states('T072',{passed:true},['已验证','已验证','已验证']),['reference','pass','pass'])
  assert.deepEqual(states('T073',{passed:false},['不支持','已验证','已验证']),['reference','fail','fail'])
  assert.deepEqual(states(null,null,['已验证','无此数据','未验证']),['none','none','pending'])
})
test('file actions identify the editor and distinguish merge from diagnosis',async()=>{
  const {FileActions}=await import('../src/shell/workflows.mjs')
  const ctx={state:{root:'A'},editor:{current:{name:'记事本'}}}
  const labels=conflict=>FileActions({ctx,file:'Scripts/Hand.cs',conflict}).props.children.slice(0,2).map(x=>x.props.children)
  assert.deepEqual(labels(true),['在记事本中打开','交给 AI 合并'])
  assert.deepEqual(labels(false),['在记事本中打开','交给 AI'])
})
test('compile view never revives a stale result or hides warnings on success',async()=>{
  const {compileView}=await import('../src/shell/verify.mjs')
  const record={projectRoot:'A',compileId:'new',passed:true,warnings:[{}]}
  const view=o=>compileView({root:'A',attempt:'new',record,...o})
  assert.equal(view({attempt:'old'}).record,null)
  assert.equal(view({root:'B'}).record,null)
  assert.equal(view({compiling:true}).record,null)
  assert.equal(view({}).record.warnings.length,1)
  assert.equal(view({record:{...record,passed:false,error:{code:'mod-studio/compile-cancelled'}}}).status,'已取消编译')
})
test('a basename alone or a duplicate UID cannot select a preset',async()=>{
  const {presetLocation}=await import('../src/shell/workflows.mjs')
  const a={uid:'x',className:'Demo'},d={cards:[a]}
  assert.equal(presetLocation(d,'Other/Demo.cs'),null)
  assert.deepEqual(presetLocation(d,'Scripts\\Cards\\Demo.cs'),{tab:'cards',id:'x'})
  assert.equal(presetLocation({cards:[a,{...a,className:'Another'}]},'Scripts/Cards/Demo.cs'),null)
  assert.deepEqual(presetLocation({character:a},'Scripts/Characters/Demo.cs'),{tab:'character',id:'x'})
})
test('missing context distinguishes skipped data and unselected logs',async()=>{
  const {missingContext,canAcceptAnalysis}=await import('../src/shell/design-analysis.mjs')
  assert.deepEqual(missingContext({design:true,logs:false},{design:[]}),['设计原文'])
  assert.deepEqual(missingContext({relatedData:true},{relatedData:{presets:[],code:[{}]}}),[])
  const issue={id:'a',batch:'batch1',batches:['old']}
  for(const id of ['old','batch1',''])assert.equal(canAcceptAnalysis(issue,{id,issueId:'a',analysis:'x'}),false)
  assert.equal(canAcceptAnalysis(issue,{id:'new',issueId:'b',analysis:'x'}),false)
  assert.equal(canAcceptAnalysis(issue,{id:'new',issueId:'a',analysis:'x'}),true)
})
test('changes count a mixed file once and deduplicate its keys',async()=>{
  const {changeCounts}=await import('../src/shell/workflows.mjs')
  assert.deepEqual(changeCounts([{path:'a.json'},{path:'./a.json'}],['x','y','x'].map(key=>({path:'a.json',key,type:'create'}))),{files:1,keys:2})
})
test('source key coverage distinguishes no source, zero, and partial coverage',async()=>{
  const {coverageLabel}=await import('../src/shell/workflows.mjs')
  assert.equal(coverageLabel({covered:1,total:2,count:5}),'1 / 2')
  assert.equal(coverageLabel({covered:0,total:0}),'0 / 0')
  assert.equal(coverageLabel({covered:null,total:null}),'缺少主语言')
})
test('localization delta excludes unchanged values and deferred cleanup',async()=>{
  const {localizationDelta,transformKeyChanges}=await import('../src/key-changes.mjs')
  const before={same:{a:1},edit:1,stale:3,manual:'user'}
  const after={...before,edit:2,add:1}
  assert.deepEqual(localizationDelta('p',before,after),[{path:'p',key:'edit',type:'update'},{path:'p',key:'add',type:'create'}])
  delete after.stale
  assert.ok(localizationDelta('p',before,after).some(x=>x.type==='remove'&&x.key==='stale'))
  assert.throws(()=>transformKeyChanges('unknown'),/anchor/)
})

test('context explicitly lists missing original and skipped sources without reading unsupported files',async()=>{
  const {context}=await import('../src/shell/design-analysis.mjs')
  const calls=[]
  const ctx={state:{root:'R',project:{},scan:{items:[{file:'Scripts/Scout.cs'},{file:'Scout.json'}]}},drafts:{},
    api:async(_,p)=>{calls.push(p.path);return {text:'class Scout {}'}}}
  const data=await context(ctx,{items:[],docs:[]},{id:'issue',related:'Scout',context:{design:true,relatedData:true,logs:false},attachments:[{name:'test.log',text:'trace'}]})
  assert.deepEqual(calls,['Scripts/Scout.cs'])
  assert.deepEqual(data.跳过文件,['Scout.json'])
  assert.deepEqual(data.缺少未发送,['设计原文'])
  assert.deepEqual(data.附件清单,['test.log'])
  assert.equal('logs' in data,false)
})

test('skipped class identifiers resolve only to a unique non-generated scanned file',async()=>{
  const {conflictLocation}=await import('../src/shell/workflows.mjs')
  const conflict={path:'Scout',reason:'class-already-exists'}
  const first={className:'Scout',file:'Scripts/Scout.cs'}
  assert.equal(conflictLocation(conflict,[first]).path,'Scripts/Scout.cs')
  assert.equal(conflictLocation(conflict,[first,{...first,file:'alt/Scout.cs'}]).unresolved,true)
  assert.equal(conflictLocation(conflict,[{...first,isGenerated:true}]).unresolved,true)
  assert.equal(conflictLocation({path:'untrusted',reason:'invalid-class-name'},[]).unresolved,true)
})

test('primary coverage includes missing required keys without counting an empty key twice',async()=>{
 const {languageRows}=await import('../src/shell/workflows.mjs')
 const rows=languageRows({languages:[{code:'zhs',keys:['a'],declared:['a','b'],total:2,covered:1},{code:'en',total:2,covered:1}],primaryGaps:[{file:'x',key:'c'}],presetGaps:[{file:'x',key:'d'}]})
 assert.equal(rows[0].total,4)
 assert.equal(rows[1].total,2)
})
