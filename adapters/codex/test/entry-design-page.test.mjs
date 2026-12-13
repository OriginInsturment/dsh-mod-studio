import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as html} from 'react-dom/server'
import {EntityEntry,EntityEntryPage,copyText,designLine,entityEdits} from '../src/shell/entity-entry.mjs'

const fields=[
  {key:'PassiveVal',label:'被动数值',value:0,type:'number',file:'Orb.cs',line:8},
  {key:'locale:zhs:DEMO-ORB.description',label:'说明（zhs）',value:'获得 {Focus} 点集中。',type:'textarea',file:'orbs.json'},
  {key:'EvokeVal',label:'激发数值',value:777,type:'number',readOnly:true,reason:'归属不明'},
]
const props={status:h('span',null,'状态栏'),actions:h('button',null,'提交栏'),entry:{name:'星辰',kind:'orb',file:'Orb.cs'},fields,mode:'source',values:{PassiveVal:'4'}}
test('单行修改不重排 Markdown、无歧义才改，保留 CRLF，仅独立草稿可追加缺项',()=>{
  const original='### 涟漪\r\n- 规则:  0\r\n\n未识别段落'
  const rule=designLine(original,'规则')
  assert.equal(rule.value,'0')
  assert.equal(rule.replace('星辰'),original.replace('0','星辰'))
  assert.equal(designLine(original+'\n规则：2','规则'),null)
  assert.equal(designLine(original,'执行时机'),undefined)
  assert.equal(designLine(original,'执行时机',{copy:true}).replace('回合开始'),original+'\r\n执行时机：回合开始')
})
test('即使只截取半行也不提供原文分区追加；已有唯一字段可以改，删除后不再追加',()=>{
  const body='星辰：回合开始时',full=body+'\n被动时机：结束'
  const edit=(value,content=value)=>html(h(EntityEntryPage,{...props,mode:'design',values:{content},
    fields:[{key:'content',label:'设计段落',value,type:'textarea'}]}))
  for(const page of [edit(body),edit(full,body),edit(body,full)]){
    assert.doesNotMatch(page,/data-entry-field="line:|填写后追加/)
    assert.match(page,/完整正文/)
  }
  assert.match(edit(full),/data-entry-field="line:被动时机"[^>]*value="结束"/)
  assert.doesNotMatch(edit(full),/data-entry-field="line:激发效果与数值"/)
  assert.match(html(h(EntityEntryPage,{...props,mode:'copy',fields:[],value:{title:'新文档',content:body}})),/data-entry-field="line:被动时机"/)
})
test('多文件选择传递主实现，设计和副本不继承所选主实现',()=>{
  const events=[],entry={kind:'mechanism',name:'消散',files:['A.cs','B.cs']},design={excerpt:'消散规则'}
  const {copy,editSource,editDesign}=entityEdits(value=>events.push(value),entry,design)
  const selected={...entry,file:'B.cs'}
  editSource(selected);editDesign(selected);copy()
  assert.deepEqual(events.map(x=>[x.mode,x.entry.file]),[['source','B.cs'],['design',undefined],['copy',undefined]])
  assert.equal(events[2].design.excerpt,'消散规则')
})
test('四入口使用同一事务外壳，无需挂载弹窗，设计副本仅带入原文和新标题',()=>{
  const ctx={state:{root:'isolated',project:{modId:'Sample'}}}
  for(const kind of ['ancient','orb','monster','monsterRule','mechanism']){
    const entry={name:'日晷',kind,designId:'item',docId:'doc',files:['Private.cs']}
    const design={excerpt:'日晷：触发一次。',files:['Private.cs']}
    const render=mode=>html(h(EntityEntry,{ctx,entry,design,mode}))
    for(const mode of ['design','source'])assert.match(render(mode),/class="entity-entry-page ct-editor ct-full".*ct-editActions.*← 返回库.*ms2-presetGrid.*ms2-presetMain.*ms2-form.*ms2-presetSide/s)
    const copied=render('copy')
    assert.match(copied,/ct-editActions.*保存为新设计文档.*ms2-presetMain.*日晷 副本.*日晷：触发一次。.*ms2-presetSide/s)
    assert.doesNotMatch(copied,/Private\.cs|role="dialog"|<main/)
  }
})
test('原识别属性仅供核对，不能伪装为正文中的已有字段',()=>{
  const page=html(h(EntityEntryPage,{...props,mode:'copy',fields:[],value:{title:'测试',content:'自由段落'},design:{details:{passive:{value:42},randomPool:false}}}))
  assert.match(page,/原识别属性.*被动.*42.*随机球池.*否/s)
  assert.doesNotMatch(page,/value="42"/)
})
test('源码页预览只采用核实的字段；保留零值、来源和只读原因，核对差异时冻结控件',()=>{
  const page=html(h(EntityEntryPage,{...props,values:{...props.values,EvokeVal:'888'}}))
  assert.match(page,/data-entry-mode="source"/)
  assert.match(page,/data-entry-field="PassiveVal"[^>]*value="4"/)
  assert.match(page,/Orb\.cs · 第 8 行/)
  assert.match(page,/归属不明/)
  assert.doesNotMatch(page,/data-entry-field="EvokeVal"|888|<main|role="dialog"/)
  assert.match(page,/实时预览.*被动数值.*4/s)
  assert.match(html(h(EntityEntryPage,{...props,diff:{}})),/ct-editActions.*提交栏.*状态栏/s)
  assert.doesNotMatch(html(h(EntityEntryPage,{...props,diff:{}})),/data-entry-field=/)
})
test('源码独立副本仅采用明确归属的文案、数值；不得带入只读值、实现路径或逻辑',()=>{
  const text=copyText(props.entry,fields)
  assert.match(text,/被动数值：0/)
  assert.match(text,/获得 \{Focus\} 点集中。/)
  assert.doesNotMatch(text,/777|Orb\.cs|orbs\.json|DEMO-ORB/)
  assert.match(copyText(props.entry,[]),/星辰.*被动.*激发/s)
})
for(const [kind,group] of Object.entries({orb:'被动',ancient:'选项池',monster:'行动循环',monsterRule:'适用',mechanism:'触发条件'})){
  test(kind+' · 编辑和新建使用同一类型分区；原文、草稿与新文档标题相互独立',()=>{
    const entry={kind,name:'星辰'},excerpt='星辰：原文',content='修改后 <核对>'
    const shared={...props,entry,excerpt,values:{content},fields:[{key:'content',label:'设计段落 · 第一章',value:excerpt,type:'textarea'}]}
    const edit=html(h(EntityEntryPage,{...shared,mode:'design'}))
    const copy=html(h(EntityEntryPage,{...shared,mode:'copy',value:{title:'星辰 副本',content}}))
    for(const page of [edit,copy]){
      assert.ok(page.includes(group))
      assert.match(page,/ct-full.*ms2-presetGrid.*ms2-presetMain.*ms2-form.*ms2-section.*ms2-presetSide.*ms2-liveCard/s)
      assert.doesNotMatch(page,/分区编辑|完整表单|<details/)
      assert.match(page,/data-entry-field="content"/)
      assert.match(page,/实时预览.*修改后 &lt;核对&gt;/s)
      assert.match(page,/星辰：原文/)
      assert.doesNotMatch(page,/<main|role="dialog"/)
    }
    assert.doesNotMatch(edit,/data-entry-field="title"/)
    assert.match(copy,/data-entry-field="title"[^>]*value="星辰 副本"/)
  })
}
