import test from 'node:test'
import assert from 'node:assert/strict'
import { workspace, designCounts, extractable, groups, mergeItems, fromRules, issueContext, safeResult, serialize } from '../src/shell/design-model.mjs'

test('design: legacy source registrations stay out of extraction, saved project wins',()=>{
  const drafts=[{uid:'a',title:'A',content:'正文'},{uid:'b',sourcePath:'a.docx',content:''},{uid:'c',category:'废案',content:'x'}]
  const w=workspace(null,drafts)
  assert.deepEqual(extractable(w).map(d=>d.id),['a'])
  assert.equal(w.docs[1].category,'参考')
  assert.deepEqual(workspace({...w,docs:[]},drafts).docs,[])
  assert.throws(()=>workspace({version:2},drafts))
})
test('design: review groups conflicts and retains unselected items and manual file links',()=>{
  const doc={id:'doc',title:'标题',content:'一\n二'}
  const a=fromRules(doc,[{id:'1',line:2,kind:'cards',name:'A',ready:true,preset:{cost:1}}])[0]
  assert.equal(a.excerpt,'二')
  const b={...a,id:'2',candidate:{preset:{cost:2}}}
  assert.equal(groups([a,b])[0].length,2)
  assert.deepEqual(mergeItems([{...a,files:['x.cs']},{id:'u'}],[a]).map(x=>x.files),[['x.cs'],undefined])
})
test('design: scans do not invent links, monster rules count separately',()=>{
  const value=designCounts({designFiles:[{path:'x.cs',kind:'monster',className:'X'}]},{docs:[{id:'d',content:'规则\n山猫\n冰球',category:'设计'}],items:[{kind:'monsterRule',name:'规则'},{kind:'monster',name:'山猫',files:['x.cs']},{kind:'orb',name:'冰球'}].map(i=>({...i,docId:'d',excerpt:i.name}))})
  assert.deepEqual(value,{monsters:{code:1,preset:2,total:2},ancients:{code:0,preset:0,total:0},orbs:{code:0,preset:1,total:1}})
})
test('analysis: opt-out context is absent, AI does not get unrelated data',()=>{
  const result=issueContext({title:'x',context:{version:true},analysis:'old',version:'1.0'}, {logs:'private',design:'private',version:'1.0'})
  assert.doesNotMatch(JSON.stringify(result),/private|old/)
  assert.equal(result.version,'1.0')
})
test('design: AI result validation rejects broken graph and invalid records',()=>{
  assert.throws(()=>safeResult({id:'x',items:[{name:'A'}]}))
  assert.throws(()=>safeResult({id:'x',flow:{nodes:[],edges:[{from:'a',to:'b'}]}}))
  assert.equal(safeResult({id:'x',issueId:'a',analysis:'结果'}).analysis,'结果')
})
test('design: autosaves are serialized across page unmounts and can recover after failure',async()=>{
  let done
  const log=[]
  const first=serialize('root','workspace',()=>new Promise(resolve=>{done=resolve}))
  const next=serialize('root','workspace',()=>log.push(2))
  await new Promise(resolve=>setTimeout(resolve,5))
  assert.deepEqual(log,[])
  done()
  await Promise.all([first,next])
  await assert.rejects(serialize('root','workspace',async()=>{throw Error('retry')}))
  await serialize('root','workspace',()=>log.push(3))
  assert.deepEqual(log,[2,3])
})
test('design: legacy reference markers in both locales are not design text',()=>{
  const docs=['DOCX/PDF 只登记为来源引用','DOCX/PDF stays as a source reference','已吸收的正文'].map((text,i)=>({uid:String(i),sourcePath:'a.docx',content:'# A\n\n> '+text}))
  assert.deepEqual(extractable(workspace(null,docs)).map(d=>d.id),['2'])
})
test('analysis: pasted text logs travel with the selected issue',()=>{
  assert.equal(issueContext({title:'A',log:'sample'},{logs:'other'}).log,'sample')
})
test('design: malformed AI result cannot bypass source review or break React rendering',()=>{
  assert.throws(()=>safeResult({id:'b',items:[{id:'x',kind:'cards',name:'A',candidate:{kind:'cards',preset:{},effectSummary:{}}}]}))
})
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {Editor,AssociationReview} from '../src/shell/design.mjs'
import {ExtractionReview,reviewSession,acceptInspection} from '../src/shell/extraction-review.mjs'
import {reviewRows} from '../src/shell/review-model.mjs'
import {Entities,Code} from '../src/shell/design-code.mjs'
import {Analysis} from '../src/shell/design-analysis.mjs'
test('unrelated quotes cannot become a design, code link, summary or review choice',async()=>{
 const {currentDesign,entityRows,reviewable,sourceRange}=await import('../src/shell/design-model.mjs')
 const w=workspace(null,[{uid:'main',content:'行商只在第二幕出现。'}])
 const wrong={id:'wrong',kind:'ancient',name:'驿站',docId:'main',line:1,excerpt:w.docs[0].content,files:['A.cs']}
 const good={...wrong,id:'right',aliases:['行商'],name:'旅人'}
 const state={project:{},designFiles:[{kind:'ancient',path:'A.cs',className:'Station'}]}
 w.items=[wrong]
 assert.deepEqual(reviewable(w,[wrong,good]),[good])
 assert.equal(sourceRange(w.docs[0],wrong),null)
 assert.deepEqual(currentDesign(w).items,[])
 assert.deepEqual(designCounts(state,w).ancients,{preset:0,total:1,code:1})
 assert.equal(entityRows(state,w,'ancients')[0].design,null)
 const ctx={state,tab:'ancients'}
 const editor=render(h(Editor,{w,ctx}))
 assert.match(editor,/dd-compact-title.*AI 识别.*本次识别要求.*开始识别/s)
 assert.doesNotMatch(editor,/驿站|dd-ai-name/)
 const page=render(h(Entities,{w,ctx}))
 assert.doesNotMatch(page,/行商只在|在设计文档中打开/)
 assert.match(page,/来源待核对/)
 const review=render(h(AssociationReview,{w,ctx,batch:{items:[wrong]}}))
 assert.match(review,/驿站.*来源待核对/s)
 assert.doesNotMatch(review,/行商只在|type="checkbox"/)
 const valid=render(h(AssociationReview,{w,ctx,batch:{items:[good]}}))
 assert.match(valid,/行商只在/)
 assert.doesNotMatch(valid,/checked=/)
 const session=reviewSession({},'fixture')
 session.w=w
 const batch={id:'a',seq:1,docIds:['main'],items:[wrong]}
 acceptInspection(session,{batch,rows:reviewRows({batch,workspace:w}),token:'preview'})
 const blocked=render(h(ExtractionReview,{ctx,session}))
 assert.match(blocked,/驿站.*来源待核对/s)
 assert.match(blocked,/aria-label="勾选驿站" disabled/)
 assert.doesNotMatch(blocked,/行商只在|checked=/)
})
test('missing, stale, ambiguous and unconfirmed design records remain distinguishable',async()=>{
 const {sourceStatus,reviewable}=await import('../src/shell/design-model.mjs')
 const w=workspace(null,[{uid:'d',content:'山猫\n山猫\nWildcat'}])
 const i={name:'山猫',docId:'d',excerpt:'山猫',line:2}
 assert.equal(sourceStatus(w,i),'已核对')
 assert.equal(sourceStatus(w,{...i,docId:null}),'无关联')
 assert.equal(sourceStatus(w,{...i,docId:'gone'}),'来源已失效')
 assert.equal(sourceStatus(w,{...i,excerpt:'山猫扑击'}),'原文已修改')
 assert.equal(sourceStatus(w,{...i,line:4}),'来源待核对')
 assert.deepEqual(reviewable(w,[{...i,excerpt:''},{...i,excerpt:'Wildcat',name:'cat'},{...i,excerpt:'Wildcat',aliases:[' ']}]),[])
 assert.deepEqual(reviewable({docs:[{id:'d',category:'设计',content:'行商。'}]},[{...i,excerpt:'行商。',aliases:['。']}]),[])
 assert.deepEqual(reviewable({docs:[w.docs[0],{...w.docs[0],content:'同号文档\n山猫'}]},[i]),[])
})
test('batch labels use local dates or a readable ordinal, never an internal id',async()=>{
 const {batchLabel}=await import('../src/shell/design-model.mjs')
 assert.equal(batchLabel({id:'trial',createdAt:'2026-12-10T03:40:00',items:[{},{}]},0),'12-10 03:40 · 2 项')
 assert.equal(batchLabel({id:'obsolete',items:[{}]},1),'批次 2 · 1 项')
})
test('design UI: templates, read-only source, conflict choices and all six routed screens render against fixtures',()=>{
  const ctx={state:{root:'fixture',designFiles:[{path:'Cards/Example.cs'}],project:{version:'1.0'},scan:{items:[{file:'Cards/Example.cs'}]}},drafts:{},readConsoleLogs:()=>[]}
  const w=workspace(null,[{uid:'a',title:'初稿',content:'设计正文'}])
  const props={ctx,w}
  const editor=render(h(Editor,props))
  assert.match(editor,/class="dl [^"]*".*class="lst [^"]*".*class="pv [^"]*".*class="ol /s)
  assert.match(editor,/aria-label="提取 初稿"/)
  assert.match(editor,/设计正文/)
  assert.match(editor,/>AI 识别<\/button>/)
  assert.doesNotMatch(editor,/机制解析|确认发送|规则解析|等待 AI|一键识别|通过聊天/)
  const menu=editor.match(/<select[^>]*aria-label="插入模板"[^>]*>(.*?)<\/select>/s)?.[1]
  assert.doesNotMatch(menu,/<optgroup|内容页|设计条目/)
  assert.deepEqual([...menu.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map(m=>m[1]),
    ['＋ 插入模板','角色','机制','卡牌','状态','遗物','药水','事件','附魔','先古','怪物','充能球'])
  const batch={items:['a','b'].map(id=>({id,kind:'cards',docId:'a',name:'设计正文',excerpt:'设计正文',generated:id==='b'}))}
  const old=render(h(AssociationReview,{...props,batch}))
  assert.match(old,/历史识别结果 · 只读/)
  assert.doesNotMatch(old,/type="checkbox"|保存所选关联|导入预设/)
  const session=reviewSession({},'fixture')
  session.w=w
  Object.assign(batch,{id:'ab',seq:1,docIds:['a']})
  const slot=acceptInspection(session,{batch,rows:reviewRows({workspace:w,batch}),token:'fixture'})
  slot.focus='b'
  const review=render(h(ExtractionReview,{ctx,session}))
  assert.match(review,/多个来源指向同一目标/)
  assert.match(review,/已选 0 项.*确认写入内容页/s)
  assert.match(review,/不进卡池/)
  assert.match(render(h(Code,props)),/去 AI 识别.*直接浏览文件/s)
  assert.match(render(h(Code,props)),/class="bar".*id="code".*class="col dd-panel mechanisms".*class="file on".*Example.cs.*class="col viewer/s)
  assert.match(render(h(Analysis,props)),/class="ag".*class="panel il".*class="fq".*class="drop dd-drop".*class="ctx"/s)
  assert.match(render(h(Analysis,props)),/getlogs/)
  for(const [tab,label] of Object.entries({monsters:'怪物规则',ancients:'先古',orbs:'充能球'})){
    const page=render(h(Entities,{...props,ctx:{...ctx,tab}}))
    assert.match(page,new RegExp(label))
    assert.doesNotMatch(page,/导入为预设/)
  }
})
test('design: modified sections retain exact text ranges for navigation, including deletions',async()=>{
  const {changedRange}=await import('../src/shell/design-model.mjs')
  assert.deepEqual(changedRange('A\nB\nC','A\nXX\nC'),{start:2,end:4,line:2})
  assert.deepEqual(changedRange('ABC','AC'),{start:1,end:1,line:1})
  assert.equal(changedRange('A','A'),null)
})
test('design: AI suggestions cannot reclassify reference documents as candidate sources',async()=>{
  const {reviewable}=await import('../src/shell/design-model.mjs')
  const w=workspace(null,[{uid:'a',content:'A'},{uid:'b',category:'参考',content:'B'}])
  const items=[{id:'x',docId:'a',name:'A',excerpt:'A'},{id:'y',docId:'b',name:'B',excerpt:'B'},{id:'z',docId:'missing',name:'A',excerpt:'A'}]
  assert.deepEqual(reviewable(w,items),[items[0]])
})

test('design: every native parser kind can round-trip through the saved project',async()=>{
  const {DESIGN_KINDS}=await import('../../../design.js')
  const w=workspace(null,[{uid:'a',content:'设计'}])
  w.items=fromRules(w.docs[0],DESIGN_KINDS.map(kind=>({id:kind,kind,line:1,name:kind,preset:{}})))
  assert.deepEqual(workspace(w).items.map(i=>i.kind),[...DESIGN_KINDS])
})
test('review: preserve canonical ids, remap rule and mechanism references, reject cross-kind overwrite',()=>{
  const old=[{id:'old',name:'守护',kind:'mechanism'},{id:'r0',kind:'monsterRule',name:'回血'}]
  const items=mergeItems(old,[{id:'fresh',kind:'mechanism',name:'守护'},{id:'r1',kind:'monsterRule',name:'回血'},{id:'m',kind:'monster',name:'狼',rules:['r1'],mechanisms:['fresh']}])
  assert.deepEqual(items.map(i=>i.id),['old','r0','m'])
  assert.deepEqual(items[2].rules,['r0'])
  assert.deepEqual(items[2].mechanisms,['old'])
  assert.throws(()=>mergeItems(old,[{id:'old',kind:'monster',name:'狼'}]))
})
test('review: only complete supported candidates explicitly marked ready can be imported',async()=>{
  const {canImport,designDigest}=await import('../src/shell/design-model.mjs')
  const item={id:'a',docId:'doc',name:'A',kind:'cards',line:1,excerpt:'A',status:'可生成预设',
    candidate:{name:'A',kind:'cards',ready:true,fields:{cost:1,type:'攻击'},preset:{className:'Demo',cost:1,type:'Attack'}}}
  const digest=await designDigest({docs:[]})
  const check=i=>safeResult({id:'batch',designDigest:digest,items:[i]})
  assert.ok(canImport(item))
  check(item)
  for(const preset of [{className:'Demo'},{className:'Demo',cost:'1',type:'Attack'},{className:'Demo',cost:1,type:'NonCard'},{className:'Demo',cost:3,type:'Attack'}]){
    const malformed={...item,candidate:{...item.candidate,preset}}
    assert.equal(canImport(malformed),false)
    assert.throws(()=>check(malformed))
  }
  for(const i of [{...item,generated:true},{...item,status:'人工实现'},{...item,status:'缺数值'},{...item,candidate:{...item.candidate,ready:undefined}},{...item,candidate:{...item.candidate,fields:{}}}])assert.equal(canImport(i),false)
  assert.throws(()=>check({...item,status:'拟生成'}))
  assert.throws(()=>check({...item,candidate:{...item.candidate,fields:{}}}))
  assert.throws(()=>check({...item,line:{}}))
  assert.throws(()=>safeResult({id:'batch',items:[item]}))
})
test('review: stale design and history batches are checked separately',async()=>{
  const {designDigest,assertCurrent,batches}=await import('../src/shell/design-model.mjs')
  const w=workspace(null,[{uid:'a',content:'旧'}])
  const r={id:'now',items:[],designDigest:await designDigest(w)}
  await assertCurrent(w,r)
  w.docs[0].content='新'
  await assert.rejects(assertCurrent(w,r),/重新提取/)
  assert.deepEqual(batches(r,{batches:[r,{id:'previous',items:[]}]}).map(v=>v.id),['now','previous'])
})
test('analysis: only allowlisted code is read and screenshots are kept out of text',async()=>{
  const {context}=await import('../src/shell/design-analysis.mjs')
  const {imagesOf,checkIssues}=await import('../src/shell/design-model.mjs')
  const calls=[]
  const ctx={state:{project:{},root:'r'},drafts:{},api:async(a,p)=>{calls.push([a,p.path]);return {text:'code'}}}
  const issue={id:'i',related:'Match',context:{relatedData:true},attachments:[{name:'a.png',data:'data:image/png;base64,AAAA'},{name:'a.txt',text:'log'}]}
  const data=await context(ctx,{items:[{name:'Match',files:['a.cs','D/b.gd','.env','.git/x.cs','D/.hidden/f.cs','../a.cs','C:/bad.cs','dev.json']}]},issue)
  assert.deepEqual(calls,[['ai-code-read','a.cs'],['ai-code-read','D/b.gd']])
  assert.doesNotMatch(JSON.stringify(data),/base64/)
  assert.match(JSON.stringify(data),/log/)
  assert.equal(imagesOf(issue).length,1)
  assert.throws(()=>checkIssues([{log:'汉'.repeat(2100000)}]),/6 MiB/)
})
test('invalid workspace documents cannot break shell navigation',async()=>{
  const {shellDocs}=await import('../src/shell/design-model.mjs')
  for(const docs of [{},[null],[{id:'a',category:'设计',content:42}]]){
    const w={version:1,docs,items:[]}
    assert.deepEqual(shellDocs(w),[])
    assert.throws(()=>workspace(w),/不兼容/)
  }
  assert.equal(shellDocs(null),undefined)
  assert.deepEqual(shellDocs({docs:[{category:'参考',title:'t',content:'x'}]}),[])
})
test('inactive sources survive without reassignment',async()=>{
  const {currentDesign,designDigest,sourceRange}=await import('../src/shell/design-model.mjs')
  const {compareSaved}=await import('../src/shell/design-ui.mjs')
  const w=workspace(null,[{uid:'d',content:'A\nA'}])
  const i={id:'i',kind:'monster',docId:'d',files:['A.cs'],name:'A',line:2,excerpt:'A'}
  w.items=[i]
  const batch={designDigest:await designDigest(w)}
  assert.deepEqual(sourceRange(w.docs[0],i),{start:2,end:3})
  assert.equal(sourceRange(w.docs[0],{...i,line:3}),null)
  for(const category of ['参考','废案',null]){
    if(category)w.docs[0].category=category
    else w.docs=[]
    assert.deepEqual(currentDesign(w).items,[])
    assert.deepEqual(w.items[0].files,['A.cs'])
    const incoming={...i,id:'j',docId:'new',files:[]}
    assert.equal(mergeItems(w.items,[incoming]).length,2)
    assert.deepEqual(mergeItems(w.items,[incoming],{j:'i'})[0].files,['A.cs'])
    await assert.rejects(compareSaved({},w,batch),/重新提取/)
  }
})
test('entity links require confirmed identity',async()=>{
  const {entityRows}=await import('../src/shell/design-model.mjs')
  for(const kind of ['ancient','monster','orb']){
    const tab=kind+'s',w=workspace(null,[{uid:'d',content:'A'}])
    w.items=[{id:'i',kind,name:'A',docId:'d',excerpt:'A'}]
    const state={designFiles:['a/A.cs','b/A.cs'].map(path=>({path,kind,className:'A'}))}
    assert.equal(entityRows(state,w,tab).length,3)
    w.items[0].files=['a/A.cs']
    assert.deepEqual(designCounts(state,w)[tab],{code:2,preset:1,total:2})
    assert.equal(designCounts({},w)[tab].code,null)
    w.docs=[]
    assert.equal(designCounts(state,w)[tab].preset,0)
  }
})
test('design: invalid shell data and generated manifest maps are safe',()=>{
  for(const docs of [{},[null],[{category:'设计',content:42}]]){
    assert.equal(designCounts(null,{docs,items:{}}).orbs.preset,0)
  }
  const ctx={state:{root:'fixture',designFiles:[{path:'A.cs'}],manifest:{files:{'A.cs':'hash'}}}}
  assert.match(render(h(Code,{ctx,w:workspace(null)})),/生成/)
})
test('design: filtered sources cannot be imported through unrelated excerpts',async()=>{
  const {reviewable}=await import('../src/shell/design-model.mjs')
  const w=workspace(null,[{uid:'a',content:'测试原文'}])
  const i={id:'1',docId:'a',excerpt:'伪造'}
  assert.deepEqual(reviewable(w,[i]),[])
})

test('support files cannot merge an orb with a different class',async()=>{
 const {entityRows}=await import('../src/shell/design-model.mjs')
 const state={designFiles:[{path:'read.md'},{path:'M.cs',kind:'monster',className:'M'},{path:'X.cs',kind:'orb',className:'X'}]}
 const d={id:'a',docId:'d',name:'A',kind:'orb',className:'Alpha',files:['read.md','X.cs','M.cs'],rules:['r'],mechanisms:['m']}
 const w={docs:[{id:'d',content:'A',category:'设计'}],items:[{...d,excerpt:'A'}]}
 const rows=entityRows(state,w,'orbs')
 assert.equal(rows.length,2);assert.equal(rows[0].className,'Alpha')
 assert.equal(designCounts(state,w).orbs.code,1)
 const updated=mergeItems([d],[{...d,rules:[],mechanisms:[]}])[0]
 assert.deepEqual(updated.rules,['r']);assert.deepEqual(updated.mechanisms,['m'])
})

test('untyped helpers and files with ambiguous declarations do not count as an implementation',async()=>{
 const {entityRows}=await import('../src/shell/design-model.mjs')
 const state={designFiles:[{path:'Helper.cs'},{path:'TwoModels.cs'}]}
 const w={docs:[{id:'d',category:'设计',content:'红'}],items:[{id:'o',kind:'orb',name:'红',excerpt:'红',docId:'d',files:['Helper.cs','TwoModels.cs']}]}
 assert.equal(designCounts(state,w).orbs.code,0)
 const [row]=entityRows(state,w,'orbs')
 assert.deepEqual(row.files,[])
 assert.deepEqual(row.support,['Helper.cs','TwoModels.cs'])
})
