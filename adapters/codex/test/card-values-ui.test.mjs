import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {libraryRows} from '../src/shell/content-model.mjs'
import {createEditSession} from '../src/shell/edit-buffer.mjs'

const source=name=>readFile(new URL('../src/shell/'+name+'.mjs',import.meta.url),'utf8')
const model=()=>import('../src/shell/card-values-model.mjs')
test('快捷编辑位于操作区之后，默认收起，未保存时回访能继续编辑',async()=>{
  const [{createElement:h},{renderToStaticMarkup:html},{CardValues},{valueSession,cacheValues,editDescription}]=await Promise.all([
    import('react'),import('react-dom/server'),import('../src/shell/card-values.mjs'),model()])
  const ctx={view:{},state:{root:'P',project:{modId:'Echo'},manifest:{files:{}}},contentTools:{}}
  const row={item:code,code,file:code.file}
  const render=()=>html(h(CardValues,{ctx,row,renderCard:()=>h('b',null,'卡图'),actions:h('nav',null,'原操作区')}))
  assert.match(render(),/卡图.*原操作区.*<details class="dsec ct-values"><summary>描述与动态变量/)
  assert.doesNotMatch(render(),/textarea|确认写回原卡/)
  cacheValues(ctx,valueSession(ctx,row),editDescription(local,'未保存内容'))
  assert.match(render(),/<details [^>]*open=""[^>]*>.*未保存.*未保存内容/s)
})
const card={uid:'a',className:'Echo',title:'回响',cost:2,costUpgrade:-1,description:'保留原文',descriptionManual:false,
  hasAttack:true,damage:7,upgradeDamage:2,hits:2,draw:1,upgradeDraw:0,
  powers:[{name:'WeakPower',amount:2,upgrade:0,target:'Self',note:'保留'}],
  dynamicVars:[{className:'ScaleVar',key:'Scale',value:3,upgrade:1,meta:'保留'}],semanticEffects:[{action:'custom'}]}
const code={className:'Echo',file:'Cards/Echo.cs',isGenerated:false}
const snapshot={revision:'r1',rows:[
  {id:'d',name:'Base',before:7,after:9},
  {id:'c',name:'Calculated',before:7,after:9,derivedFrom:'d',readonly:'随基数'},
  {id:'v',name:'Bonus',before:3,after:3,linked:true,canSplit:true},
  {id:'f',name:'Fixed',before:1,after:1,linked:true,canSplit:false},
  {id:'x',name:'Unknown',readonly:'无法定位'}]}

test('库和详情保留升级切换，预设编辑直接打开完整表单和内置预览',async()=>{
  const [library,detail,editor]=await Promise.all(['content','content-detail','content-editor'].map(source))
  assert.match(library,/segment\(v\?'升级后':'升级前',\(\)=>toggle\(v\),up===v/)
  assert.match(library,/LazyGameCard,\{[^}]*\bup\b/)
  assert.match(library,/ContentDetail,\{[\s\S]*upgraded:up/)
  assert.match(detail,/tools.GameCard,\{[^}]*\bupgraded\b/)
  assert.ok(detail.includes('upgradeSwitch(upgraded,toggle)'),'详情保留切换')
  assert.match(detail,/h\(CardValues,/)
  assert.match(editor,/h\(Form,\{.*studio,project,draft/)
  assert.doesNotMatch(editor,/分区编辑|advanced\?/)
  const ui=await source('card-values')
  assert.match(ui,/h\('details',[^\n]*ct-values/)
  assert.match(ui,/h\('summary',[^\n]*描述与动态变量/)
  assert.ok(ui.includes('新增升级语句'))
  assert.match(ui,/升级前.*升级后/)
  assert.match(ui,/card-values-read/)
  assert.match(ui,/card-values-preview/)
  assert.match(ui,/card-values-apply/)
  assert.match(ui,/ctx\.rescan\(/)
})

test('仅可编辑手写卡提示修改范围；常用变量保留英文键名，未知键不作猜测',async()=>{
  const {valueLabel}=await model()
  assert.equal(typeof valueLabel,'function')
  assert.deepEqual(['Damage','CalculationBase','ExtraDamage','CalculatedDamage','Block','Rune','constructor'].map(valueLabel),
    ['伤害 · Damage','计算基数 · CalculationBase','额外伤害 · ExtraDamage','计算伤害 · CalculatedDamage','格挡 · Block','Rune','constructor'])
  const ui=await source('card-values')
  assert.match(ui,/!draft&&editable&&hint\('只改声明和升级值，战斗中的额外计算不变。'\)/)
})

test('数值继续编辑与池内选卡复用详情聚焦、滚动及最新返回目标',async()=>{
  const library=await source('content')
  assert.ok(library.includes('()=>showCard(row.id)'),'继续编辑必须定位详情而非只切换选中项')
  assert.ok(library.includes('PoolPage,{ctx,rows,props,focus,directory,showCard}'))
  const show=library.slice(library.indexOf('const showCard='),library.indexOf('if(form)return'))
  assert.match(show,/requestAnimationFrame[\s\S]*last\.current=.*aria-pressed="true"/)
  assert.match(show,/detail\.current\?\.focus\([\s\S]*detail\.current\?\.scrollIntoView\(/)
  assert.ok(library.includes('goBack:()=>last.current?.focus()'))
})

test('编辑独立基数不改变右列，计算结果跟随但不提交；联动右列仅允许显式拆分',async()=>{
  const {editValue,valueTable}=await model()
  let data=editValue(snapshot,'d','before','10')
  data=editValue(data,'v','before','4')
  data=editValue(data,'f','before','-0.125')
  assert.deepEqual(valueTable(data).rows.slice(0,4).map(x=>[+x.before,+x.after]),[[10,9],[10,9],[4,4],[-0.125,-0.125]])
  for(const id of ['c','x','f'])assert.equal(editValue(data,id,'after','55'),data)
  data=editValue(data,'v','after','8')
  data=editValue(data,'v','before','5')
  assert.deepEqual(valueTable(data).changes,[{id:'d',before:10,after:9},{id:'v',before:5,after:8},{id:'f',before:-0.125,after:-0.125}])
  assert.equal(snapshot.rows[0].before,7)
})

test('无效输入保留但禁止提交，恢复原值不产生变更',async()=>{
  const {editValue,valueTable}=await model()
  for(const value of ['',' ','-','0x10','1e3','Infinity','2147483648','-2147483648','1.0000001']){
    const data=editValue(snapshot,'v','before',value)
    assert.equal(valueTable(data).rows[2].before,value)
    assert.ok(valueTable(data).issue,JSON.stringify(value))
    assert.deepEqual(valueTable(data).changes,[])
  }
  assert.deepEqual(valueTable(editValue(snapshot,'d','after','9')).changes,[])
})

test('计算伤害不为负，次数向零截断；输入不完整及初始读取不覆盖 Host 结果',async()=>{
  const {editValue,valueTable}=await model()
  const rows=[{id:'base',name:'CalculationBase',before:-3.5,after:2.1},
    {id:'damage',derivedFrom:'base',derivedKind:'CalculatedDamageVar',before:0,after:2.1},
    {id:'count',derivedFrom:'base',derivedKind:'CalculatedHitCountVar',before:-3,after:2}]
  assert.deepEqual(valueTable({rows}).rows,rows)
  const data=editValue(editValue({rows},'base','before','-1.2'),'base','after','4.7')
  assert.deepEqual(valueTable(data).rows.slice(1).map(r=>[r.before,r.after]),[[0,4.7],[-1,4]])
  assert.equal(valueTable(editValue(data,'base','after','')).rows[2].after,'—')
})

test('确认必须携带同一预览的原版本和数值，编辑后不能复用令牌',async()=>{
  const {editValue,valuePayload}=await model()
  const data=editValue(snapshot,'d','after','6')
  const target={projectRoot:'P',file:code.file,className:'Echo'}
  const payload={...target,revision:'r1',changes:[{id:'d',before:7,after:6}]}
  assert.deepEqual(valuePayload(target,data),payload)
  const preview={data,token:'T',additions:['statement']}
  assert.deepEqual(valuePayload(target,data,preview),{...payload,confirm:true,token:'T'})
  assert.throws(()=>valuePayload(target,editValue(data,'d','after','8'),preview))
  assert.throws(()=>valuePayload(target,snapshot))
})

test('按面板、项目、文件、类名隔离输入和刷新警告；撤销只清除当前卡',async()=>{
  const {valueSession,cacheValues}=await model()
  const ctx={view:{},reviewWarnings:new Set(),state:{root:'P'}}
  const row={item:code,code,file:code.file}
  const a=valueSession(ctx,row)
  cacheValues(ctx,a,snapshot)
  assert.equal(valueSession(ctx,row).working,snapshot)
  assert.equal(valueSession({...ctx,view:{}},row).working,undefined)
  assert.equal(valueSession({...ctx,state:{root:'Q'}},row).working,undefined)
  assert.equal(valueSession(ctx,{...row,file:'Other.cs'}).working,undefined)
  const b=valueSession(ctx,{...row,item:{...code,className:'Other'}})
  assert.equal(b.working,undefined)
  cacheValues(ctx,b,snapshot)
  assert.equal(ctx.reviewWarnings.size,2)
  cacheValues(ctx,a,null)
  assert.equal(ctx.reviewWarnings.size,1)
  assert.equal(valueSession(ctx,row).working,undefined)
  assert.equal(b.working,snapshot)
})

test('切卡期间写回成功仍能看到最近备份，既不恢复已提交的输入也不串到其他卡或工程',async()=>{
  const {valueSession,cacheValues,pendingValues}=await model()
  const ctx={state:{root:'P'},view:{},reviewWarnings:new Set()}
  const row={item:code,file:code.file},other={item:{className:'Other'},file:code.file}
  for(const path of ['a.bak','b.bak']){
    const session=valueSession(ctx,row)
    cacheValues(ctx,session,snapshot)
    assert.equal(valueSession(ctx,other).message,undefined)
    session.message='已写回原卡。备份：'+path
    cacheValues(ctx,session,null)
    const reopened=valueSession(ctx,row)
    assert.equal(reopened.message,'已写回原卡。备份：'+path)
    assert.ok(!reopened.working)
    assert.equal(ctx.reviewWarnings.size,0)
    assert.deepEqual(pendingValues(ctx,[row]),[])
    assert.equal(valueSession(ctx,other).message,undefined)
    assert.equal(valueSession({...ctx,state:{root:'Q'}},row).message,undefined)
    assert.equal(valueSession({...ctx,view:{}},row).message,undefined)
  }
})

test('筛选、删除或同名预设遮挡手写卡时仍能定位或单独撤销缓存',async()=>{
  const {valueSession,cacheValues,pendingValues}=await model()
  const ctx={view:{},reviewWarnings:new Set(),state:{root:'P'}}
  const row={id:'code:Echo',item:code,code,file:code.file}
  const session=valueSession(ctx,row)
  cacheValues(ctx,session,snapshot)
  assert.deepEqual(pendingValues(ctx,[row]),[{session,row}])
  assert.deepEqual(pendingValues(ctx,[{...row,item:card,draft:card}]),[{session,row:undefined}])
  assert.deepEqual(pendingValues(ctx,[]),[{session,row:undefined}])
  assert.deepEqual(pendingValues({...ctx,state:{root:'Q'}},[]),[])
  cacheValues(ctx,session,null)
  assert.deepEqual(pendingValues(ctx,[]),[])
})

test('全局和详情预览先提示当前工程数值未保存，不写入、不替换原表单的保存选择',async()=>{
  const {valueSession,cacheValues,guardValuePreview}=await model()
  const events=[],ctx={view:{},state:{root:'P'},reviewWarnings:new Set(),navigate:(tab,focus)=>events.push([tab,focus])}
  const edits=ctx.edits=createEditSession(ctx,()=>{},false)
  const row={item:code,code,file:code.file},a=valueSession(ctx,row)
  cacheValues(ctx,valueSession({...ctx,state:{root:'P2'}},row),snapshot)
  ctx.reviewWarnings.add(JSON.stringify(['pending','P','cards','a']))
  let allow=false
  const release=guardValuePreview(ctx,()=>{events.push('ask');return allow})
  await edits.requestPreview()
  assert.deepEqual(events.splice(0),[['preview',undefined]])
  cacheValues(ctx,a,snapshot)
  const focus={file:code.file}
  await Promise.all([edits.requestPreview(focus),edits.requestPreview()])
  assert.deepEqual(events.splice(0),['ask'])
  allow=true
  await edits.requestPreview(focus)
  assert.deepEqual(events.splice(0),['ask',['preview',focus]])
  assert.equal(valueSession(ctx,row).working,snapshot)
  edits.register({dirty:()=>true,choose:()=>{events.push('form');return 'save'},commit:()=>{events.push('commit');return true}})
  allow=false
  await edits.requestPreview()
  assert.deepEqual(events.splice(0),['ask'])
  allow=true
  await edits.requestPreview()
  assert.deepEqual(events.splice(0),['ask','form','commit',['preview',undefined]])
  release()
  await edits.requestPreview()
  assert.deepEqual(events.splice(0),['form','commit',['preview',undefined]])
})

test('预览确认期间离开工程或解除拦截不再打开旧工程预览',async()=>{
  const events=[]
  let active=true
  const edits=createEditSession({state:{root:'P'},isCurrentProject:()=>active,navigate:tab=>events.push(tab)},()=>{},false)
  const release=edits.beforePreview(()=>{release();return true})
  await edits.requestPreview()
  edits.beforePreview(()=>{active=false;return true})
  await edits.requestPreview()
  assert.deepEqual(events,[])
})

function presetContext(){
  const other={uid:'b',className:'Other'},commits=[]
  const ctx={tab:'cards',drafts:{cards:[card,other]},state:{root:'P',project:{cards:[]}},
    contentTools:{generateCardDescription:()=>{throw Error('不应重建描述')}},
    commitReview:async(action,payload)=>{commits.push({action,payload})}}
  return {ctx,other,commits,row:libraryRows('cards',ctx.drafts,ctx.state.project)[0]}
}

test('将两列最终值反算为效果、能力和自定义增量，快捷保存只改变所选预设的数值字段',async()=>{
  const {presetValues,editValue,saveValues}=await model()
  const {ctx,row,other,commits}=presetContext()
  let data=presetValues(card)
  assert.deepEqual(data.rows.map(x=>[x.before,x.after]),[[7,9],[1,1],[2,2],[3,4]])
  for(const [i,key,v] of [[0,'before','6'],[1,'before','2'],[2,'after','5'],[3,'before','2'],[3,'after','7']]){
    data=editValue(data,data.rows[i].id,key,v)
  }
  await saveValues(ctx,row,data)
  assert.deepEqual(ctx.drafts.cards,[card,other])
  const preset={...card,damage:6,upgradeDamage:3,draw:2,
    powers:[{...card.powers[0],upgrade:3}],dynamicVars:[{...card.dynamicVars[0],value:2,upgrade:5}]}
  assert.deepEqual(commits,[{action:'card-values-preset',payload:{baseline:JSON.stringify(card),preset}}])
  assert.equal(card.powers[0].upgrade,0)
})

test('快捷保存仍用预设校验，Host 拒绝时保留输入并向用户报告冲突',async()=>{
  const {presetValues,editValue,saveValues}=await model()
  const {ctx,row,commits}=presetContext()
  const invalid={...card,cost:null}
  ctx.drafts.cards=[invalid]
  await assert.rejects(saveValues(ctx,{...row,draft:invalid},editValue(presetValues(invalid),'damage','after','12')),/费用/)
  assert.equal(commits.length,0)
  ctx.drafts.cards=[card]
  ctx.commitReview=async()=>{throw Error('原预设已变化')}
  const data=editValue(presetValues(card),'damage','after','12')
  await assert.rejects(saveValues(ctx,row,data),/原预设已变化/)
  assert.equal(data.edits.get('damage').after,'12')
  assert.equal(ctx.drafts.cards[0],card)
})

test('预设保护覆盖同名手写、冲突、草稿、过期、跨项目与不支持的负增量',async()=>{
  const {presetValues,editValue,saveValues}=await model()
  for(const [setup,reason,value='11'] of [
    [({ctx})=>ctx.state.project.cards=[{...code,isGenerated:true},code],/同名/],
    [({row})=>row.conflict=true,/冲突/],
    [({ctx})=>ctx.edits={loaded:false},/草稿/],
    [({ctx})=>ctx.edits={loaded:true,list:()=>[{kind:'cards',value:card}]},/草稿/],
    [({ctx})=>ctx.drafts.cards=[{...card,title:'新版'}],/变更/],
    [({ctx})=>ctx.isCurrentProject=()=>false,/工程/],
    [()=>{},/负/,'5']
  ]){
    const pair=presetContext(),{ctx,row}=pair
    setup(pair)
    const old=ctx.drafts
    const data=editValue(presetValues(card),'damage','after',value)
    await assert.rejects(saveValues(ctx,row,data),reason)
    assert.equal(ctx.drafts,old)
  }
})

test('预设抽牌和能量不能产生只有升级、没有基础动作的效果',async()=>{
  const {presetValues,editValue,valueTable}=await model()
  const values=presetValues({...card,upgradeDraw:1,energy:1,upgradeEnergy:2})
  for(const id of ['draw','energy']){
    const data=editValue(values,id,'before','0')
    assert.match(valueTable(data).issue,/基础/)
    assert.deepEqual(valueTable(data).changes,[])
    assert.equal(valueTable(editValue(data,id,'after','0')).issue,'')
  }
})

const local={revision:'v1',rows:[],description:'原文',localeFile:'zhs/cards.json',localeKey:'Echo.description'}
const target={projectRoot:'P',file:code.file,className:code.className}
test('同目录换 Mod 不共享快捷编辑缓存或预览警告，读写、撤销与预设均携带身份',async()=>{
  const {valueSession,cacheValues,pendingValues,guardValuePreview,presetValues,editDescription,saveValues,renderDetail,undoValues,recordWrite}=await model()
  const {ctx,row,commits}=presetContext()
  ctx.state.project.modId='First'
  ctx.reviewWarnings=new Set()
  ctx.view={}
  const hand={item:code,file:code.file},session=valueSession(ctx,hand)
  assert.deepEqual(session.target,{...target,modId:'First'})
  cacheValues(ctx,session,local)
  const other={...ctx,state:{root:'P',project:{modId:'Second'}}}
  assert.equal(valueSession(other,hand).working,undefined)
  assert.deepEqual(pendingValues(other,[hand]),[])
  other.edits=createEditSession({...other,navigate:()=>{}},()=>{},false)
  guardValuePreview(other,()=>assert.fail('不属于新 Mod 的编辑不能阻塞预览'))
  await other.edits.requestPreview()
  const calls=[]
  ctx.api=async(action,payload)=>{calls.push([action,payload]);return {}}
  ctx.rescan=async()=>{}
  await renderDetail(ctx,valueSession(ctx,row),card,presetValues(card))
  assert.equal(calls[0][1].modId,'First')
  await saveValues(ctx,row,editDescription(presetValues(card),'新文案'))
  assert.equal(commits[0].payload.modId,'First')
  recordWrite(ctx,session,{backup:'a',undoToken:'undo'})
  await assert.rejects(undoValues(other,session,'undo'),/工程/)
  await undoValues(ctx,session,'undo')
  assert.equal(calls.at(-1)[1].modId,'First')
})

test('无变量卡单改描述，预览和确认同一原文变更，撤销后不再可提交',async()=>{
  const {editDescription,valuePayload,valueTable}=await model()
  const description='获得 {Block:diff()} 点格挡。\n[gold]保留[/gold]。'
  const data=editDescription(local,description)
  const payload={...target,revision:'v1',changes:[],description}
  assert.equal(valueTable(data).dirty,true)
  assert.deepEqual(valuePayload(target,data),payload)
  const preview={token:'once',data}
  assert.deepEqual(valuePayload(target,data,preview),{...payload,token:'once',confirm:true})
  assert.throws(()=>valuePayload(target,editDescription(data,'其他'),preview),/重新预览/)
  const restored=editDescription(data,'原文')
  assert.equal(valueTable(restored).dirty,false)
  assert.throws(()=>valuePayload(target,restored),/没有/)
  assert.equal(local.description,'原文')
})

test('只读描述仍可修改数值；空白或超长原文不得连同数值提交',async()=>{
  const {editDescription,editValue,valuePayload,valueTable}=await model()
  const orig={...snapshot,...local,rows:snapshot.rows}
  const locked={...orig,descriptionIssue:'未找到唯一的中文键'}
  assert.equal(editDescription(locked,'改写'),locked)
  const changed=editValue(locked,'d','before','4')
  const changes=[{id:'d',before:4,after:9}]
  assert.deepEqual(valuePayload(target,changed),{...target,revision:'v1',changes})
  const numeric=editValue(orig,'d','before','4')
  for(const value of ['',' \n\t','文'.repeat(8193)]){
    const data=editDescription(numeric,value)
    assert.equal(valueTable(data).description,value)
    assert.equal(valueTable(data).dirty,true)
    assert.throws(()=>valuePayload(target,data),/描述/)
  }
  const description='文'.repeat(8192)
  assert.deepEqual(valuePayload(target,editDescription(numeric,description)),{...target,revision:'v1',changes,description})
})

test('预设说明与数值联合预览使用副本，单独改描述也可保存，未改原文保留自动生成',async()=>{
  const {presetValues,editValue,editDescription,previewPreset,saveValues}=await model()
  const {ctx,row,commits}=presetContext()
  const original=presetValues(card,()=> '自动生成 {Damage:diff()}')
  assert.equal(original.description,'自动生成 {Damage:diff()}')
  const description='额外 {Damage:diff()} 点伤害'
  const text=editDescription(original,description)
  const combined=editValue(text,'damage','before','5')
  const expected={...card,description,descriptionManual:true}
  assert.deepEqual(previewPreset(card,combined),{...expected,damage:5,upgradeDamage:4})
  assert.deepEqual(previewPreset(card,editDescription(combined,original.description)),{...card,damage:5,upgradeDamage:4})
  assert.equal(ctx.drafts.cards[0].description,'保留原文')
  assert.equal(ctx.drafts.cards[0].damage,7)
  assert.equal(commits.length,0)
  await saveValues(ctx,row,text)
  assert.deepEqual(commits[0].payload,{baseline:JSON.stringify(card),preset:expected})
  await saveValues(ctx,row,combined)
  assert.deepEqual(commits[1].payload.preset,{...expected,damage:5,upgradeDamage:4})
  assert.equal(presetValues(expected,()=> '错误自动文案').description,description)
})

test('预设详情把重复状态和条件原文交给 Host，仅临时预览副本带富文本和标记',async()=>{
  const {renderDetail,presetValues,editValue,editDescription}=await model()
  const draft={...card,powers:[...card.powers,{...card.powers[0],amount:1}]}
  const description='{IfUpgraded:show:强化|普通}：{WeakPower:diff()}'
  const data=editDescription(editValue(presetValues(draft),'power:1','after','3'),description)
  const expected={...draft,descriptionManual:true,description,powers:[draft.powers[0],{...draft.powers[1],upgrade:2}]}
  const requests=[],session={working:data},rich={descriptionRich:'普通：3',descriptionUpgradedRich:'强化：5'}
  const ctx={api:async(action,payload)=>{requests.push({action,payload});return {...rich,title:'无关'}}}
  const result=await renderDetail(ctx,session,draft,data)
  assert.deepEqual(requests,[{action:'card-values-render-preset',payload:{preset:expected}}])
  assert.deepEqual(result,{...expected,...rich,studioPreview:true})
  assert.equal(draft.description,'保留原文')
  assert.equal(draft.powers[1].upgrade,0)
  assert.equal(draft.studioPreview,undefined)
  const stale=renderDetail(ctx,session,draft,data)
  session.working=null
  assert.equal(await stale,undefined)
  const saved=await renderDetail(ctx,session,expected,presetValues(expected))
  assert.deepEqual(saved,{...expected,...rich,studioPreview:true},'保存预设后仍须使用同一解析器')
  assert.deepEqual(requests.at(-1),{action:'card-values-render-preset',payload:{preset:expected}})
  const ui=await source('card-values')
  assert.ok(!ui.includes('if(!enabled||data.preset)')&&!ui.includes('previewPreset('),'预设不能绕开详情防抖或回退到旧版客户端解析')
})

test('手写卡联动渲染只替换详情两份富文本，丢弃过期输入和跨工程结果',async()=>{
  const {renderDetail,editValue,editDescription}=await model()
  const card={...code,descriptionRich:'旧 7',descriptionUpgradedRich:'旧 9'}
  const requests=[]
  let active=true
  const ctx={isCurrentProject:()=>active,api:(action,payload)=>new Promise(resolve=>requests.push({action,payload,resolve}))}
  const first=editDescription({...snapshot,description:'旧 {Damage}'},'新 {Damage}')
  const second=editValue(first,'d','after','11')
  const session={working:first,target}
  const old=renderDetail(ctx,session,card,first)
  session.working=second
  const current=renderDetail(ctx,session,card,second)
  assert.equal(requests[1].action,'card-values-render')
  assert.deepEqual(requests[1].payload,{...target,revision:'r1',description:'新 {Damage}',changes:[{id:'d',before:7,after:11}]})
  const rich={descriptionRich:'新 7',descriptionUpgradedRich:'新 11'}
  requests[1].resolve({...rich,title:'不应采用的标题',file:'其他.cs'})
  assert.deepEqual(await current,{...card,...rich})
  requests[0].resolve({descriptionRich:'新 7',descriptionUpgradedRich:'新 9'})
  assert.equal(await old,undefined)
  const stale=renderDetail(ctx,session,card,second)
  active=false
  requests[2].resolve(rich)
  assert.equal(await stale,undefined)
  assert.equal(card.descriptionRich,'旧 7')
  assert.equal(card.descriptionUpgradedRich,'旧 9')
})

test('同卡保留全部备份和最新撤回令牌，确认前、编辑中和跨工程不能撤回；失败不丢凭据',async()=>{
  const {valueSession,recordWrite,undoValues,cacheValues}=await model()
  const calls=[],row={item:code,file:code.file}
  let active=true,conflict=true
  const ctx={view:{},state:{root:'P'},reviewWarnings:new Set(),isCurrentProject:()=>active,
    api:async(action,payload)=>{calls.push([action,payload]);if(conflict)throw Error('文件已变更')},rescan:async()=>calls.push('scan')}
  const session=valueSession(ctx,row)
  cacheValues(ctx,session,local)
  recordWrite(ctx,session,{backup:'a.bak',backups:['a.bak','zhs.bak'],undoToken:'U'})
  const next=valueSession(ctx,row)
  assert.match(next.message,/a\.bak.*zhs\.bak/s)
  assert.equal(next.undoToken,'U')
  assert.equal(valueSession({...ctx,state:{root:'Q'}},row).undoToken,undefined)
  assert.equal(valueSession(ctx,{...row,file:'other.cs'}).undoToken,undefined)
  assert.equal(ctx.reviewWarnings.size,0)
  await assert.rejects(undoValues(ctx,next))
  await assert.rejects(undoValues(ctx,next,'old'))
  active=false
  await assert.rejects(undoValues(ctx,next,'U'))
  active=true
  cacheValues(ctx,next,{...local,editedDescription:'新草稿'})
  await assert.rejects(undoValues(ctx,next,'U'))
  cacheValues(ctx,next,null)
  assert.deepEqual(calls,[])
  await assert.rejects(undoValues(ctx,next,'U'),/文件已变更/)
  assert.equal(valueSession(ctx,row).undoToken,'U')
  conflict=false
  await undoValues(ctx,next,'U')
  const request=['card-values-undo',{...target,undoToken:'U',confirm:true}]
  assert.deepEqual(calls,[request,request,'scan'])
  assert.equal(valueSession(ctx,row).undoToken,undefined)
  assert.match(valueSession(ctx,row).message,/已撤回/)
  await assert.rejects(undoValues(ctx,next,'U'))
})

test('详情编辑器使用防抖和清理，展示无变量说明、只读原因、写回前的本地化原文和撤回确认',async()=>{
  const [ui,library]=await Promise.all(['card-values','content'].map(source))
  assert.ok(ui.includes('本卡未声明动态数值。费用、关键词和写在代码里的常量不在此表中。'))
  assert.match(ui,/setTimeout\([\s\S]*renderDetail\([\s\S]*clearTimeout\(/)
  for(const label of ['textarea','descriptionIssue','localeFile','localeKey','原描述','新描述','撤回上次写入','确认撤回','仅在详情'])assert.ok(ui.includes(label),label)
  assert.ok(!library.includes('renderDetail('))
  assert.ok(library.includes('未保存的描述或数值'))
})

test('保存预设但未同步时列表仍显示上次扫描，详情用新预设；新卡无文件则显示预设',async()=>{
  const {galleryCard}=await model()
  const disk={...code,isGenerated:true,descriptionRich:'磁盘 7',descriptionUpgradedRich:'磁盘 9'}
  const preset={...card,descriptionManual:true,description:'新描述',damage:11}
  const [saved]=libraryRows('cards',{cards:[preset]},{cards:[disk]})
  assert.equal(galleryCard(saved),disk)
  assert.equal(saved.item,preset)
  const [fresh]=libraryRows('cards',{cards:[preset]},{cards:[]})
  assert.equal(galleryCard(fresh),preset)
  const [hand]=libraryRows('cards',{cards:[]},{cards:[code]})
  assert.equal(galleryCard(hand),code)
  const library=await source('content')
  assert.match(library,/LazyGameCard,\{[^}]*card:galleryCard\(row\),up/)
})

test('描述与数值共享同卡缓存和预览保护，撤销同时清除两项但保留上次写入凭据',async()=>{
  const {valueSession,cacheValues,recordWrite,editDescription,editValue,valueTable,guardValuePreview}=await model()
  const ctx={state:{root:'P'},view:{},reviewWarnings:new Set(),navigate:()=>assert.fail('不应预览')}
  ctx.edits=createEditSession(ctx,()=>{},false)
  const counts=[]
  guardValuePreview(ctx,n=>{counts.push(n);return false})
  const row={file:code.file,item:code},session=valueSession(ctx,row)
  recordWrite(ctx,session,{backup:'zhs.bak',undoToken:'one'})
  const original={...snapshot,description:'原始 {Damage}'}
  const text=editDescription(original,'新的 {Damage}')
  cacheValues(ctx,session,text,valueTable(text).dirty)
  await ctx.edits.requestPreview()
  const combined=editValue(text,'d','after','12')
  cacheValues(ctx,session,combined,valueTable(combined).dirty)
  await ctx.edits.requestPreview()
  assert.deepEqual(counts,[1,1])
  const returned=valueSession(ctx,row)
  assert.equal(valueTable(returned.working).description,'新的 {Damage}')
  assert.deepEqual(valueTable(returned.working).changes,[{id:'d',before:7,after:12}])
  cacheValues(ctx,returned,null)
  assert.equal(ctx.reviewWarnings.size,0)
  assert.equal(valueSession(ctx,row).working,undefined)
  assert.equal(valueSession(ctx,row).undoToken,'one')
  assert.equal(original.description,'原始 {Damage}')
  assert.equal(original.rows[0].after,9)
})
