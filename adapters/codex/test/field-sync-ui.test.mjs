import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {FieldSync,FieldTable,FieldHistory,FieldPreview,fieldRequest,versionChanges,checkFieldPreview} from '../src/shell/field-sync.mjs'

const row={id:'a',uid:'item',name:'灯',className:'Light',kind:'cards',key:'damage',label:'伤害',base:3,doc:0,form:2,code:4,
  action:'conflict',mode:'suggest',editable:true,unique:true,codeWritable:true,min:0,max:99,file:'Scripts/Light.cs'}
const change={id:'a',name:'灯',label:'伤害',before:2,after:0}
const history=[{id:'b',at:'2026-06-01T12:00:00Z',version:'1.1',changes:[change],notes:'已改',canUndo:true},
  {id:'a',at:'2026-06-01T11:00:00Z',version:'1.1',changes:[{...change,before:1,after:2}],notes:'',canUndo:false}]
const opts={operation:'add',amount:'0',rounding:'round'}
test('三个入口及字段来源，冲突不预选，零可选，受保护行给出理由',()=>{
  const ctx={state:{root:'A',project:{modId:'Demo'}}}
  for(const [initial,name] of [['sync','字段同步'],['history','字段历史'],['settings','同步设置']])
    assert.ok(render(h(FieldSync,{ctx,initial})).includes(name))
  const html=render(h(FieldTable,{rows:[row,{...row,id:'b',editable:false,codeWritable:false,reason:'外部引用'}],
    selected:new Set(),choices:{}}))
  for(const text of ['基线','设计','内容页','代码','外部引用','冲突','手动合并','请选择','>0<','disabled='])assert.ok(html.includes(text),text)
  assert.doesNotMatch(html,/checked=/)
})
test('手动预览按勾选读取，不允许空值、超界或替换未显示的字段',()=>{
  const request=choice=>fieldRequest('sync',[row],{a:choice,b:{source:'code'}},opts)
  assert.deepEqual(request({source:'doc'}),{edits:[{id:'a',value:0}]})
  assert.deepEqual(request({source:'manual',value:'0'}),{edits:[{id:'a',value:0}]})
  for(const choice of [undefined,{source:'manual',value:''},{source:'manual',value:'-1'},{source:'manual',value:'100'},{source:'id'}])
    assert.throws(()=>request(choice))
  assert.deepEqual(fieldRequest('balance',[row],{}, {...opts,operation:'multiply',amount:'1.5',rounding:'ceil'}),
    {balance:{ids:['a'],operation:'multiply',amount:1.5,rounding:'ceil'}})
  assert.throws(()=>fieldRequest('balance',[row],{},{...opts,amount:' '}))
})
test('比较按历史位置区分相同版本号，排除回到原值的变化，保留零',()=>{
  assert.deepEqual(versionChanges(history,2,0),[{...change,before:1}])
  assert.deepEqual(versionChanges(history,1,0),[change])
  assert.deepEqual(versionChanges(history,0,1),[{...change,before:0,after:2}])
  assert.deepEqual(versionChanges([{...history[0],changes:[{...change,after:1}]},history[1]],2,0),[])
  const html=render(h(FieldHistory,{history,from:1,to:0,notes:'已改'}))
  for(const text of ['1.1','已改','灯','伤害','生成更新说明','保存说明','撤销'])assert.ok(html.includes(text),text)
})
test('预览拒绝越界字段、错值、重复行及无凭据的写入，显示原值和例外',()=>{
  const sample={token:'t',changes:[change],exceptions:[],notes:'调低'}
  const request={edits:[{id:'a',value:0}]}
  const check=patch=>checkFieldPreview({...sample,...patch},[row],request)
  assert.doesNotThrow(()=>check({}))
  for(const patch of [{token:''},{changes:[]},{changes:[change,change]},{changes:[{...change,id:'b'}]},
    {changes:[{...change,before:8}]},{changes:[{...change,after:1}]},{exceptions:[{...change,id:'b',reason:'原因'}]}])
    assert.throws(()=>check(patch))
  const html=render(h(FieldPreview,{preview:{...sample,exceptions:[{id:'b',name:'瓶',label:'费用',reason:'超出范围'}],kind:'balance',request:{balance:{...opts,ids:['a','b']}}}}))
  for(const text of ['灯','伤害','瓶','费用','超出范围','四舍五入'])assert.ok(html.includes(text),text)
})
test('代码预览校验文件范围和完整差异，不接受新增文件、错位差异',()=>{
  const file={file:row.file,before:'a',after:'b',creating:false,notes:[],summary:'数值调整',
    diff:[{kind:'remove',text:'a'},{kind:'add',text:'b'}]}
  const check=patch=>checkFieldPreview({token:'t',changes:[{...file,...patch}],exceptions:[],compileStatus:'passed',diagnostics:[]},[row],{ids:['a']})
  assert.doesNotThrow(()=>check({}))
  for(const patch of [{file:'Other.cs'},{after:'c'},{creating:true},{diff:[]}])assert.throws(()=>check(patch))
  const html=render(h(FieldPreview,{preview:{kind:'code',changes:[file],exceptions:[],request:{ids:['a']},compileStatus:'failed',diagnostics:['CS1234']}}))
  for(const text of ['完整差异','写入前','写入后','Scripts/Light.cs','写入历史','手写冲突','隔离编译失败','CS1234'])assert.ok(html.includes(text),text)
})

test('批量平衡逐项核对取整结果和已选范围，允许例外，支持减法',()=>{
  const rows=[row,{...row,id:'b',form:88}]
  const request=fieldRequest('balance',rows,{},{operation:'multiply',amount:'1.25',rounding:'ceil'})
  const preview={token:'t',changes:[{...change,after:3}],exceptions:[{id:'b',name:'灯',label:'伤害',reason:'越界'}]}
  assert.doesNotThrow(()=>checkFieldPreview(preview,rows,request))
  assert.throws(()=>checkFieldPreview({...preview,changes:[{...change,after:2}]},rows,request))
  assert.throws(()=>checkFieldPreview({...preview,exceptions:[{id:'c',reason:'越界'}]},rows,request))
  assert.equal(fieldRequest('balance',[row],{},{...opts,amount:'-3'}).balance.amount,-3)
})
test('同文件多项合并可展示一份差异，编译状态缺失或未知不可确认',()=>{
  const rows=[row,{...row,id:'b'}]
  const request=fieldRequest('code',rows)
  assert.deepEqual(request,{ids:['a','b']})
  const c={file:row.file,before:'a\r\nb',after:'x\ny',creating:false,notes:[],summary:'数值调整',
    diff:[{kind:'remove',text:'a'},{kind:'remove',text:'b'},{kind:'add',text:'x'},{kind:'add',text:'y'}]}
  const preview={token:'t',changes:[c],exceptions:[],compileStatus:'skipped',diagnostics:['未安装本地编译工具']}
  assert.doesNotThrow(()=>checkFieldPreview(preview,rows,request))
  for(const patch of [{compileStatus:undefined},{compileStatus:'unknown'},{diagnostics:null},{changes:[c,c]}])
    assert.throws(()=>checkFieldPreview({...preview,...patch},rows,request))
})
test('单次保留原值时提供基线确认，净变化不误报',()=>{
  const same=[{...history[0],changes:[{...change,after:2}]}]
  assert.deepEqual(versionChanges(same,1,0),[])
  const html=render(h(FieldHistory,{history:same,from:1,to:0,notes:''}))
  assert.match(html,/确认基线/)
  assert.match(html,/净变化 · 0 项/)
})

test('关闭同步时，即使有代码建议也必须明确选择来源，独立平衡仍可执行',()=>{
  const closed={...row,mode:'off',action:'off',value:4}
  const request=(kind,choices={})=>fieldRequest(kind,[closed],choices,opts)
  assert.throws(()=>request('sync'),/请选取来源/)
  assert.throws(()=>request('code'),/明确选择/)
  assert.deepEqual(request('sync',{a:{source:'doc'}}),{edits:[{id:'a',value:0}]})
  assert.deepEqual(request('code',{a:{source:'form'}}),{ids:['a']})
  assert.deepEqual(request('balance').balance.ids,['a'])
})

test('历史比较按两个端点读取，包含未记入单次操作的变化、新增、移除与零值',()=>{
  const field=(id,form)=>({id,name:'灯',label:id,form})
  const initial=[field('伤害',8),field('费用',1),field('抽牌',0)]
  const snapshots=[
    {...history[0],snapshot:[field('伤害',0),field('格挡',0),field('费用',1)]},
    {...history[1],initial,snapshot:[field('伤害',3),field('费用',2)]}
  ]
  const expected=(id,before,after)=>({id,name:'灯',label:id,before,after})
  assert.deepEqual(versionChanges(snapshots,2,0),[
    expected('伤害',8,0),expected('抽牌',0,undefined),expected('格挡',undefined,0)])
  assert.deepEqual(versionChanges(snapshots,0,1),[
    expected('伤害',0,3),expected('格挡',0,undefined),expected('费用',1,2)])
  assert.deepEqual(versionChanges(snapshots,0,0),[])
  const html=render(h(FieldHistory,{history:snapshots,from:2,to:0,notes:''}))
  assert.match(html,/新增 · 0/)
  assert.match(html,/移除 · 0/)
  assert.doesNotMatch(html,/undefined/)
})
